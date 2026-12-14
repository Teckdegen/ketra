// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IPriceOracle} from "./IPriceOracle.sol";
import {TickPrice} from "./TickPrice.sol";

interface IClankerFactory {
    struct CreatorRights {
        address originalCreator;
        address currentCreator;
        address pendingCreator;
        address creatorRecipient;
        bytes32 poolId;
        bool metadataEditable;
    }

    function isLaunchToken(address token) external view returns (bool);
    function creatorRights(address token) external view returns (CreatorRights memory);
    function quoteConfig(address quote) external view returns (bool registered, uint8 quoteDecimals, int24 startTick);
}

interface IClankerHook {
    struct ProtocolFeeConfiguration {
        uint32 protocolTaxShare;
        uint32 minimumProtocolFeeRate;
        uint32 maximumProtocolFeeRate;
        address protocolFeeRecipient;
    }

    struct AntiSnipeConfiguration {
        uint32 startTotalFeeRate;
        uint32 windowSeconds;
    }
}

interface IStateView {
    function getSlot0(bytes32 poolId) external view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee);
}

interface IChainlinkFeed {
    function latestRoundData() external view returns (uint80, int256 answer, uint256 startedAt, uint256 updatedAt, uint80);
    function decimals() external view returns (uint8);
}

interface IUniswapV3Pool {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function observe(uint32[] calldata secondsAgos)
        external
        view
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidityCumulativeX128s);
}

/**
 * @title ClankerOracle
 * @notice USD prices for every Clanker v5 token on Base, whatever it is paired with.
 *
 * A Clanker v5 token trades in its own Uniswap v4 pool against a quote token: native ETH, USDC, cbBTC, CLANKER, a
 * tokenized stock, and so on. The price is two hops:
 *   1. the token in its quote token, from the v4 pool (StateView.getSlot0);
 *   2. the quote token in USD, from its `QuoteSource`: a Chainlink feed, or a Uniswap v3 pool's own time-weighted
 *      price against a token that has a Chainlink feed (USDC or WETH).
 * Quote sources are set by the owner, one per quote token Clanker registers. A launch whose quote has no source yet
 * waits (registration reverts) until one is added, then lists like any other.
 *
 * A spot price can be moved within one transaction, so the oracle keeps its own ring of USD samples, at most one every
 * `minSpacing`, and serves a time-weighted average over `window`. The perps contract fills trades at whichever of spot
 * and TWAP is worse for the trader.
 *
 * Registration is permissionless and checked on-chain: the token must be a Clanker v5 launch, its pool id must come
 * from the factory, and the hook must confirm the pool's token and quote token.
 */
contract ClankerOracle is IPriceOracle, Ownable2Step {
    uint256 public constant RING = 64;
    uint256 private constant Q96 = 1 << 96;

    enum Kind {
        None,
        Chainlink,
        UniswapV3
    }

    /// How a quote token is priced in USD.
    struct QuoteSource {
        Kind kind;
        address source; // Chainlink feed, or Uniswap v3 pool
        address base; // v3 only: the pool's other token; must itself have a Chainlink source
        uint8 feedDecimals; // Chainlink only
        uint8 quoteDecimals; // v3 only
        uint8 baseDecimals; // v3 only
        uint32 maxAge; // Chainlink only: oldest acceptable answer
    }

    struct Pool {
        bytes32 id;
        address quote;
        bool tokenIsCurrency0;
        uint8 tokenDecimals;
        uint8 quoteDecimals;
        uint48 launchTime;
    }

    struct Sample {
        uint64 time;
        uint192 price; // USD per whole token, 1e18
    }

    IClankerFactory public immutable factory;
    address public immutable hook;
    IStateView public immutable stateView;
    /// Base's L2 sequencer uptime feed: no prices while the sequencer is down or just back up.
    IChainlinkFeed public immutable sequencer;

    uint32 public window = 10 minutes;
    uint32 public minSpacing = 30 seconds;
    uint32 public sequencerGrace = 1 hours;

    mapping(address quote => QuoteSource) public quoteSources;
    mapping(address token => Pool) public pools;
    mapping(address token => Sample[RING]) private samples;
    mapping(address token => uint256) public sampleCount;

    event Registered(address indexed token, bytes32 indexed poolId, address indexed quote, uint48 launchTime);
    event Poked(address indexed token, uint256 price);
    event QuoteSourceSet(address indexed quote, Kind kind, address source, address base, uint32 maxAge);
    event ParamsSet(uint32 window, uint32 minSpacing, uint32 sequencerGrace);

    error NotClanker();
    error NoQuoteSource(address quote);
    error NotRegistered();
    error WarmingUp();
    error BadPrice();
    error StalePrice(address quote);
    error SequencerDown();
    error BadParams();
    error BadSource();

    constructor(address factory_, address hook_, address stateView_, address sequencer_, address owner_) Ownable(owner_) {
        factory = IClankerFactory(factory_);
        hook = hook_;
        stateView = IStateView(stateView_);
        sequencer = IChainlinkFeed(sequencer_);
    }

    // ================================================================== quote sources

    /// @notice Price `quote` with a Chainlink USD feed. address(0) is native ETH.
    function setChainlinkSource(address quote, address feed, uint32 maxAge) public onlyOwner {
        if (feed == address(0) || maxAge < 10 minutes || maxAge > 2 days) revert BadSource();
        quoteSources[quote] = QuoteSource({
            kind: Kind.Chainlink,
            source: feed,
            base: address(0),
            feedDecimals: IChainlinkFeed(feed).decimals(),
            quoteDecimals: 0,
            baseDecimals: 0,
            maxAge: maxAge
        });
        _quoteUsd(quote); // must price right now
        emit QuoteSourceSet(quote, Kind.Chainlink, feed, address(0), maxAge);
    }

    /// @notice Price `quote` with a Uniswap v3 pool's TWAP against `base`, which must have a Chainlink source.
    function setUniswapV3Source(address quote, address pool, address base) public onlyOwner {
        if (quoteSources[base].kind != Kind.Chainlink) revert BadSource();
        address token0 = IUniswapV3Pool(pool).token0();
        address token1 = IUniswapV3Pool(pool).token1();
        if (!((token0 == quote && token1 == base) || (token0 == base && token1 == quote))) revert BadSource();
        quoteSources[quote] = QuoteSource({
            kind: Kind.UniswapV3,
            source: pool,
            base: base,
            feedDecimals: 0,
            quoteDecimals: _decimalsOf(quote),
            baseDecimals: _decimalsOf(base),
            maxAge: 0
        });
        _quoteUsd(quote); // reverts if the pool cannot serve a full-window TWAP yet
        emit QuoteSourceSet(quote, Kind.UniswapV3, pool, base, 0);
    }

    struct V3Source {
        address quote;
        address pool;
        address base;
    }

    function setUniswapV3Sources(V3Source[] calldata list) external onlyOwner {
        for (uint256 i; i < list.length; i++) setUniswapV3Source(list[i].quote, list[i].pool, list[i].base);
    }

    function removeQuoteSource(address quote) external onlyOwner {
        delete quoteSources[quote];
        emit QuoteSourceSet(quote, Kind.None, address(0), address(0), 0);
    }

    // ================================================================== registration

    /// @notice Verify a Clanker v5 token and its pool, then take its first price sample.
    function register(address token) external returns (bytes32 poolId) {
        if (pools[token].id != bytes32(0)) return pools[token].id;
        if (!factory.isLaunchToken(token)) revert NotClanker();
        poolId = factory.creatorRights(token).poolId;
        if (poolId == bytes32(0)) revert NotClanker();

        (bool initialized, bool tokenIsCurrency0, address poolToken, address quote, uint48 launched) = _poolConfig(poolId);
        if (!initialized || poolToken != token) revert NotClanker();
        if (quoteSources[quote].kind == Kind.None) revert NoQuoteSource(quote);

        pools[token] = Pool({
            id: poolId,
            quote: quote,
            tokenIsCurrency0: tokenIsCurrency0,
            tokenDecimals: IERC20Metadata(token).decimals(),
            quoteDecimals: _decimalsOf(quote),
            launchTime: launched
        });
        emit Registered(token, poolId, quote, launched);
        _record(token);
    }

    function _poolConfig(bytes32 poolId)
        internal
        view
        returns (bool initialized, bool tokenIsCurrency0, address token, address quote, uint48 launched)
    {
        (bool ok, bytes memory data) = hook.staticcall(abi.encodeWithSignature("poolConfig(bytes32)", poolId));
        if (!ok) revert NotClanker();
        // Static head of poolConfig's return; the fields after launchTime are not needed.
        (initialized, tokenIsCurrency0, token, quote,,,,, launched) = abi.decode(
            data,
            (
                bool,
                bool,
                address,
                address,
                address,
                address,
                IClankerHook.ProtocolFeeConfiguration,
                IClankerHook.AntiSnipeConfiguration,
                uint48
            )
        );
    }

    // ================================================================== prices

    /// @notice Record a sample if the last one is at least `minSpacing` old. Anyone can call it; keepers do so often.
    function poke(address token) public {
        if (pools[token].id == bytes32(0)) revert NotRegistered();
        uint256 count = sampleCount[token];
        if (count > 0 && block.timestamp < samples[token][(count - 1) % RING].time + minSpacing) return;
        _record(token);
    }

    function _record(address token) internal {
        uint256 price = spot(token);
        uint256 count = sampleCount[token];
        samples[token][count % RING] = Sample({time: uint64(block.timestamp), price: uint192(price)});
        sampleCount[token] = count + 1;
        emit Poked(token, price);
    }

    /// @inheritdoc IPriceOracle
    function spot(address token) public view returns (uint256) {
        Pool memory pool = pools[token];
        if (pool.id == bytes32(0)) revert NotRegistered();
        (uint160 sqrtPriceX96,,,) = stateView.getSlot0(pool.id);
        // Quote per whole token, 1e18, then into USD.
        uint256 inQuote = _wholePrice(sqrtPriceX96, pool.tokenIsCurrency0, pool.tokenDecimals, pool.quoteDecimals);
        uint256 price = Math.mulDiv(inQuote, _quoteUsd(pool.quote), 1e18);
        if (price == 0 || price > type(uint192).max) revert BadPrice();
        return price;
    }

    /// @notice USD per whole quote token, 1e18.
    function quoteUsd(address quote) external view returns (uint256) {
        return _quoteUsd(quote);
    }

    function _quoteUsd(address quote) internal view returns (uint256) {
        QuoteSource memory src = quoteSources[quote];
        if (src.kind == Kind.Chainlink) return _chainlink(quote, src);
        if (src.kind == Kind.UniswapV3) {
            uint32[] memory ago = new uint32[](2);
            ago[0] = window;
            (int56[] memory cumulatives,) = IUniswapV3Pool(src.source).observe(ago);
            int56 delta = cumulatives[1] - cumulatives[0];
            int24 tick = int24(delta / int56(uint56(window)));
            if (delta < 0 && delta % int56(uint56(window)) != 0) tick--; // round toward negative infinity
            bool quoteIsToken0 = quote < src.base; // Uniswap orders a pool's tokens by address
            uint256 inBase = _wholePrice(TickPrice.sqrtPriceX96(tick), quoteIsToken0, src.quoteDecimals, src.baseDecimals);
            return Math.mulDiv(inBase, _chainlink(src.base, quoteSources[src.base]), 1e18);
        }
        revert NoQuoteSource(quote);
    }

    /// Decimals of a quote token: native ETH is 18; registered Clanker quotes come from the factory's registry.
    function _decimalsOf(address quote) internal view returns (uint8) {
        if (quote == address(0)) return 18;
        (bool registered, uint8 decimals,) = factory.quoteConfig(quote);
        return registered ? decimals : IERC20Metadata(quote).decimals();
    }

    function _chainlink(address quote, QuoteSource memory src) internal view returns (uint256) {
        if (src.kind != Kind.Chainlink) revert NoQuoteSource(quote);
        if (address(sequencer) != address(0)) {
            (, int256 down, uint256 since,,) = sequencer.latestRoundData();
            if (down != 0 || block.timestamp - since < sequencerGrace) revert SequencerDown();
        }
        (, int256 answer,, uint256 updatedAt,) = IChainlinkFeed(src.source).latestRoundData();
        if (answer <= 0) revert BadPrice();
        if (block.timestamp - updatedAt > src.maxAge) revert StalePrice(quote);
        return Math.mulDiv(uint256(answer), 1e18, 10 ** src.feedDecimals);
    }

    /**
     * @dev Uniswap's sqrtPriceX96 gives currency1 raw units per currency0 raw unit. Returns the other side per one
     * whole `subject` (the asset being priced), scaled to 1e18.
     */
    function _wholePrice(uint160 sqrtPriceX96, bool subjectIsCurrency0, uint8 subjectDecimals, uint8 otherDecimals)
        internal
        pure
        returns (uint256)
    {
        if (sqrtPriceX96 == 0) revert BadPrice();
        // Other raw units per whole subject, times 1e18.
        uint256 scale = 10 ** subjectDecimals * 1e18;
        uint256 raw = subjectIsCurrency0
            ? Math.mulDiv(Math.mulDiv(sqrtPriceX96, sqrtPriceX96, Q96), scale, Q96)
            : Math.mulDiv(Math.mulDiv(scale, Q96, sqrtPriceX96), Q96, sqrtPriceX96);
        return raw / 10 ** otherDecimals;
    }

    /// @inheritdoc IPriceOracle
    function twap(address token) public view returns (uint256) {
        uint256 count = sampleCount[token];
        if (count == 0) revert NotRegistered();
        uint256 start = block.timestamp - window;
        uint256 end = block.timestamp;
        uint256 weighted;
        uint256 oldest = count > RING ? count - RING : 0;
        // Walk back from the newest sample; each one holds its price until the next sample (or now).
        for (uint256 i = count; i > oldest; i--) {
            Sample memory s = samples[token][(i - 1) % RING];
            uint256 from = s.time > start ? s.time : start;
            if (end > from) weighted += uint256(s.price) * (end - from);
            if (s.time <= start) return weighted / window;
            end = s.time;
        }
        revert WarmingUp(); // not yet a full window of history
    }

    /// @inheritdoc IPriceOracle
    function ready(address token) external view returns (bool) {
        uint256 count = sampleCount[token];
        if (count == 0) return false;
        uint256 oldest = count > RING ? count - RING : 0;
        return samples[token][oldest % RING].time <= block.timestamp - window;
    }

    function launchTime(address token) external view returns (uint256) {
        return pools[token].launchTime;
    }

    /// @inheritdoc IPriceOracle
    function marketCap(address token) external view returns (uint256) {
        uint256 supply = IERC20Metadata(token).totalSupply();
        return Math.mulDiv(spot(token), supply, 10 ** pools[token].tokenDecimals);
    }

    function latestSample(address token) external view returns (uint64 time, uint192 price) {
        uint256 count = sampleCount[token];
        if (count == 0) return (0, 0);
        Sample memory s = samples[token][(count - 1) % RING];
        return (s.time, s.price);
    }

    // ================================================================== owner

    /// @dev RING samples, one per minSpacing at most, must cover the window, or the TWAP could never be served.
    function setParams(uint32 window_, uint32 minSpacing_, uint32 sequencerGrace_) external onlyOwner {
        if (window_ < 2 minutes || window_ > 2 hours || minSpacing_ == 0 || uint256(minSpacing_) * (RING - 2) < window_) {
            revert BadParams();
        }
        window = window_;
        minSpacing = minSpacing_;
        sequencerGrace = sequencerGrace_;
        emit ParamsSet(window_, minSpacing_, sequencerGrace_);
    }
}
