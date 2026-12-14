// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IPriceOracle} from "../IPriceOracle.sol";

/// Test oracle: prices set by hand.
contract MockOracle is IPriceOracle {
    mapping(address => uint256) public spotPrice;
    mapping(address => uint256) public twapPrice;
    mapping(address => uint256) public launched;
    mapping(address => bool) public isReady;

    function set(address token, uint256 spot_, uint256 twap_) external {
        spotPrice[token] = spot_;
        twapPrice[token] = twap_;
        isReady[token] = true;
    }

    function setLaunch(address token, uint256 time) external {
        launched[token] = time;
    }

    function register(address token) external view returns (bytes32) {
        require(launched[token] != 0, "not clanker");
        return keccak256(abi.encode(token));
    }

    function poke(address) external {}

    function spot(address token) external view returns (uint256) {
        return spotPrice[token];
    }

    function twap(address token) external view returns (uint256) {
        return twapPrice[token];
    }

    function ready(address token) external view returns (bool) {
        return isReady[token];
    }

    function launchTime(address token) external view returns (uint256) {
        return launched[token];
    }

    /// Defaults to 1B tokens at the spot price, like a Clanker launch.
    mapping(address => uint256) public capOverride;

    function setMarketCap(address token, uint256 cap) external {
        capOverride[token] = cap;
    }

    function marketCap(address token) external view returns (uint256) {
        return capOverride[token] != 0 ? capOverride[token] : spotPrice[token] * 1e9;
    }
}
