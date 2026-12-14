// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IPriceOracle} from "./IPriceOracle.sol";

/**
 * @title DradePerps
 * @notice Perps on every Clanker v5 token, settled in USDC on Base.
 *
 * - Liquidity: LPs deposit USDC and get dLP shares. The pool takes the other side of every trade and earns all fees.
 * - Markets: only admins (the owner and the listers it names) can list. A token must be a Clanker v5 launch, verified
 *   on-chain by the oracle, at least `minLaunchAge` old, and worth at least `minMarketCap`. The Drade keeper is a
 *   lister: it lists every Clanker v5 token as soon as it crosses the market cap floor.
 * - Positions: isolated margin, one long and one short per trader per token, up to `maxLeverage` (never above 2x).
 * - Safety: a position's profit is capped at `maxProfitBps` of its margin, and that maximum is reserved from the pool
 *   when it opens, so every possible payout is always funded. Trades are priced on the worse of spot and TWAP for the
 *   trader, liquidations on TWAP. Per-market open interest caps keep any one meme from sinking the pool.
 * - The owner can tune bounded parameters, cap or freeze a market (close-only) and pause new positions. The owner can
 *   never move LP or trader funds; closing and liquidating always stay open.
 */
contract DradePerps is ERC20, Ownable2Step, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    uint256 private constant BPS = 10_000;
    /// Hard ceiling on leverage; setParams cannot go above it.
    uint16 public constant MAX_LEVERAGE = 2;

    IERC20 public immutable usdc;
    IPriceOracle public immutable oracle;

    struct Params {
        uint16 maxLeverage; // 1 or 2 (x)
        uint16 openFeeBps;
        uint16 closeFeeBps;
        uint16 maintenanceBps; // liquidate when equity < size * maintenanceBps
        uint32 maxProfitBps; // profit cap as a share of margin, e.g. 50_000 = 5x margin
        uint32 borrowBpsPerDay; // paid to LPs on position size
        uint32 minLaunchAge; // seconds after launch before a token can be listed
        uint32 lpLock; // seconds after a deposit before those shares can leave
        uint64 minMargin; // USDC, 6 decimals
        uint64 liquidatorReward; // USDC paid from the liquidated margin
        uint64 defaultMarketCap; // USDC of open interest per side per market
        uint64 minMarketCap; // whole USD: a token must be worth at least this to be listed
    }

    struct Market {
        bool listed;
        bool frozen; // close-only
        uint128 cap; // 0 = defaultMarketCap
        uint128 longOI;
        uint128 shortOI;
    }

    struct Position {
        uint128 size; // USDC notional
        uint128 margin; // USDC after the open fee
        uint128 entry; // USD per token, 1e18
        uint128 reserve; // max profit, held back from the pool
        uint64 openedAt;
    }

    Params public params;
    mapping(address token => Market) public markets;
    address[] public marketList;
    mapping(bytes32 key => Position) public positions;

    /// USDC that belongs to LPs (fees and trader losses in, trader profits and withdrawals out).
    uint256 public poolAmount;
    /// Sum of open positions' maximum profits; never more than poolAmount.
    uint256 public reserved;
    mapping(address lp => uint256) public lastDeposit;
    /// Admins allowed to list markets, besides the owner (e.g. the keeper).
    mapping(address account => bool) public listers;

    event MarketListed(address indexed token, bytes32 poolId);
    event MarketUpdated(address indexed token, uint128 cap, bool frozen);
    event Deposited(address indexed lp, uint256 amount, uint256 shares);
    event Withdrawn(address indexed lp, uint256 amount, uint256 shares);
    event Opened(address indexed trader, address indexed token, bool isLong, uint256 size, uint256 margin, uint256 price, uint256 fee);
    event MarginAdded(address indexed trader, address indexed token, bool isLong, uint256 amount);
    event Closed(address indexed trader, address indexed token, bool isLong, uint256 price, int256 pnl, uint256 fees, uint256 payout);
    event Liquidated(address indexed trader, address indexed token, bool isLong, address indexed liquidator, uint256 price, uint256 reward);
    event ParamsSet(Params params);
    event ListerSet(address indexed account, bool allowed);

    error NotListed();
    error AlreadyListed();
    error TooYoung();
    error MarketClosed();
    error NotReady();
    error PositionExists();
    error NoPosition();
    error BadSize();
    error Slippage();
    error CapReached();
    error PoolTooSmall();
    error Locked();
    error NotLiquidatable();
    error BadParams();
    error ZeroAmount();
    error NotLister();
    error BelowMarketCap(uint256 marketCap);

    constructor(address usdc_, address oracle_, address owner_) ERC20("Drade LP", "dLP") Ownable(owner_) {
        usdc = IERC20(usdc_);
        oracle = IPriceOracle(oracle_);
        params = Params({
            maxLeverage: 2,
            openFeeBps: 10,
            closeFeeBps: 10,
            maintenanceBps: 500,
            maxProfitBps: 50_000,
            borrowBpsPerDay: 50,
            minLaunchAge: 1 hours,
            lpLock: 1 days,
            minMargin: 5e6,
            liquidatorReward: 1e6,
            defaultMarketCap: 5_000e6,
            minMarketCap: 5_000
        });
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    // ================================================================== markets

    modifier onlyLister() {
        if (!listers[msg.sender] && msg.sender != owner()) revert NotLister();
        _;
    }

    /// @notice List a Clanker v5 token. Admins only; the oracle checks it is a real launch with a priced quote token.
    function listMarket(address token) external onlyLister whenNotPaused returns (bytes32 poolId) {
        if (markets[token].listed) revert AlreadyListed();
        poolId = oracle.register(token);
        if (block.timestamp < oracle.launchTime(token) + params.minLaunchAge) revert TooYoung();
        uint256 cap = oracle.marketCap(token);
        if (cap < uint256(params.minMarketCap) * 1e18) revert BelowMarketCap(cap / 1e18);
        markets[token].listed = true;
        marketList.push(token);
        emit MarketListed(token, poolId);
    }

    function marketCount() external view returns (uint256) {
        return marketList.length;
    }

    function capOf(address token) public view returns (uint256) {
        uint256 cap = markets[token].cap;
        return cap == 0 ? params.defaultMarketCap : cap;
    }

    // ================================================================== liquidity

    function deposit(uint256 amount) external nonReentrant returns (uint256 shares) {
        if (amount == 0) revert ZeroAmount();
        uint256 supply = totalSupply();
        if (supply > 0 && poolAmount == 0) revert PoolTooSmall();
        shares = supply == 0 ? amount : Math.mulDiv(amount, supply, poolAmount);
        if (shares == 0) revert ZeroAmount();
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        poolAmount += amount;
        lastDeposit[msg.sender] = block.timestamp;
        _mint(msg.sender, shares);
        emit Deposited(msg.sender, amount, shares);
    }

    /// @notice Burn shares for USDC. Only liquidity not reserved for open positions can leave.
    function withdraw(uint256 shares) external nonReentrant returns (uint256 amount) {
        if (shares == 0) revert ZeroAmount();
        if (block.timestamp < lastDeposit[msg.sender] + params.lpLock) revert Locked();
        amount = Math.mulDiv(shares, poolAmount, totalSupply());
        if (amount > poolAmount - reserved) revert PoolTooSmall();
        _burn(msg.sender, shares);
        poolAmount -= amount;
        usdc.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount, shares);
    }

    /// Fresh deposits stay put for `lpLock`, including through transfers.
    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0) && block.timestamp < lastDeposit[from] + params.lpLock) revert Locked();
        super._update(from, to, value);
    }

    /// Liquidity free for new positions' reserves and LP withdrawals.
    function available() external view returns (uint256) {
        return poolAmount - reserved;
    }

    // ================================================================== trading

    function key(address trader, address token, bool isLong) public pure returns (bytes32) {
        return keccak256(abi.encode(trader, token, isLong));
    }

    /**
     * @notice Open a position. `margin` USDC is pulled; the open fee comes out of it.
     * @param size USDC notional, at most (margin - fee) * maxLeverage.
     * @param acceptablePrice worst entry: a ceiling for longs, a floor for shorts (1e18 USD per token).
     */
    function open(address token, bool isLong, uint256 margin, uint256 size, uint256 acceptablePrice)
        external
        nonReentrant
        whenNotPaused
    {
        Market storage market = markets[token];
        if (!market.listed) revert NotListed();
        if (market.frozen) revert MarketClosed();
        bytes32 id = key(msg.sender, token, isLong);
        if (positions[id].size != 0) revert PositionExists();

        Params memory p = params;
        uint256 fee = size * p.openFeeBps / BPS;
        if (margin < p.minMargin + fee) revert BadSize();
        uint256 net = margin - fee;
        if (size < net || size > net * p.maxLeverage) revert BadSize();

        uint256 price = _tradePrice(token, isLong, true);
        if (isLong ? price > acceptablePrice : price < acceptablePrice) revert Slippage();

        if (isLong) {
            if (market.longOI + size > capOf(token)) revert CapReached();
            market.longOI += uint128(size);
        } else {
            if (market.shortOI + size > capOf(token)) revert CapReached();
            market.shortOI += uint128(size);
        }

        uint256 reserve = net * p.maxProfitBps / BPS;
        poolAmount += fee;
        if (reserved + reserve > poolAmount) revert PoolTooSmall();
        reserved += reserve;

        usdc.safeTransferFrom(msg.sender, address(this), margin);
        positions[id] = Position({
            size: uint128(size),
            margin: uint128(net),
            entry: uint128(price),
            reserve: uint128(reserve),
            openedAt: uint64(block.timestamp)
        });
        emit Opened(msg.sender, token, isLong, size, net, price, fee);
    }

    /// @notice Add margin to move a position's liquidation price further away.
    function addMargin(address token, bool isLong, uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        Position storage position = positions[key(msg.sender, token, isLong)];
        if (position.size == 0) revert NoPosition();
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        position.margin += uint128(amount);
        emit MarginAdded(msg.sender, token, isLong, amount);
    }

    /// @param acceptablePrice worst exit: a floor for longs, a ceiling for shorts.
    function close(address token, bool isLong, uint256 acceptablePrice) external nonReentrant returns (uint256 payout) {
        bytes32 id = key(msg.sender, token, isLong);
        Position memory position = positions[id];
        if (position.size == 0) revert NoPosition();
        uint256 price = _tradePrice(token, isLong, false);
        if (isLong ? price < acceptablePrice : price > acceptablePrice) revert Slippage();

        (int256 pnl, uint256 fees, int256 equity) = _equity(position, isLong, price);
        payout = equity > 0 ? uint256(equity) : 0;
        _settle(id, token, isLong, position, payout);
        if (payout > 0) usdc.safeTransfer(msg.sender, payout);
        emit Closed(msg.sender, token, isLong, price, pnl, fees, payout);
    }

    /// @notice Liquidate a position whose equity at the TWAP is below maintenance. Anyone can call; the caller is paid.
    function liquidate(address trader, address token, bool isLong) external nonReentrant returns (uint256 reward) {
        bytes32 id = key(trader, token, isLong);
        Position memory position = positions[id];
        if (position.size == 0) revert NoPosition();
        oracle.poke(token);
        uint256 price = oracle.twap(token);
        (,, int256 equity) = _equity(position, isLong, price);
        if (equity >= int256(uint256(position.size) * params.maintenanceBps / BPS)) revert NotLiquidatable();

        uint256 left = equity > 0 ? uint256(equity) : 0;
        reward = Math.min(left, params.liquidatorReward);
        // The rest of the margin stays with LPs.
        _settle(id, token, isLong, position, reward);
        if (reward > 0) usdc.safeTransfer(msg.sender, reward);
        emit Liquidated(trader, token, isLong, msg.sender, price, reward);
    }

    // ================================================================== views

    /// @notice A position with its PnL and equity at the current TWAP.
    function positionOf(address trader, address token, bool isLong)
        external
        view
        returns (Position memory position, int256 pnl, uint256 fees, int256 equity, bool liquidatable)
    {
        position = positions[key(trader, token, isLong)];
        if (position.size == 0) return (position, 0, 0, 0, false);
        (pnl, fees, equity) = _equity(position, isLong, oracle.twap(token));
        liquidatable = equity < int256(uint256(position.size) * params.maintenanceBps / BPS);
    }

    // ================================================================== internals

    /// The worse of spot and TWAP for the trader: buys pay the higher, sells get the lower.
    function _tradePrice(address token, bool isLong, bool opening) internal returns (uint256) {
        oracle.poke(token);
        if (!oracle.ready(token)) revert NotReady();
        uint256 spotPrice = oracle.spot(token);
        uint256 twapPrice = oracle.twap(token);
        bool buying = isLong == opening;
        return buying ? Math.max(spotPrice, twapPrice) : Math.min(spotPrice, twapPrice);
    }

    function _equity(Position memory position, bool isLong, uint256 price)
        internal
        view
        returns (int256 pnl, uint256 fees, int256 equity)
    {
        uint256 size = position.size;
        uint256 entry = position.entry;
        if (isLong ? price >= entry : price <= entry) {
            uint256 gain = Math.mulDiv(size, isLong ? price - entry : entry - price, entry);
            pnl = int256(Math.min(gain, position.reserve));
        } else {
            pnl = -int256(Math.mulDiv(size, isLong ? entry - price : price - entry, entry));
        }
        fees = size * params.closeFeeBps / BPS
            + Math.mulDiv(size * params.borrowBpsPerDay, block.timestamp - position.openedAt, BPS * 1 days);
        equity = int256(uint256(position.margin)) + pnl - int256(fees);
    }

    /// Remove the position and move its margin to the pool, less what is paid out.
    function _settle(bytes32 id, address token, bool isLong, Position memory position, uint256 payout) internal {
        delete positions[id];
        Market storage market = markets[token];
        if (isLong) market.longOI -= position.size;
        else market.shortOI -= position.size;
        reserved -= position.reserve;
        // payout <= margin + reserve, and reserve was already counted in poolAmount.
        poolAmount = poolAmount + position.margin - payout;
    }

    // ================================================================== owner

    function setParams(Params calldata next) external onlyOwner {
        if (
            next.maxLeverage == 0 || next.maxLeverage > MAX_LEVERAGE || next.openFeeBps > 100 || next.closeFeeBps > 100
                || next.maintenanceBps == 0 || next.maintenanceBps >= BPS / next.maxLeverage || next.maxProfitBps == 0
                || next.maxProfitBps > 200_000 || next.borrowBpsPerDay > 500 || next.lpLock > 7 days || next.minMargin == 0
        ) revert BadParams();
        params = next;
        emit ParamsSet(next);
    }

    /// @notice Let `account` list markets (or stop it).
    function setLister(address account, bool allowed) external onlyOwner {
        listers[account] = allowed;
        emit ListerSet(account, allowed);
    }

    /// @notice Set a market's open-interest cap per side (0 = default) and whether it is close-only.
    function setMarket(address token, uint128 cap, bool frozen) external onlyOwner {
        if (!markets[token].listed) revert NotListed();
        markets[token].cap = cap;
        markets[token].frozen = frozen;
        emit MarketUpdated(token, cap, frozen);
    }

    /// Stops new markets and new positions. Closing, liquidating and LP withdrawals keep working.
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }
}
