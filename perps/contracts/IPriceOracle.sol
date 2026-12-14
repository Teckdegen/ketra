// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

/// @notice USD prices for listed tokens, 1e18 = $1 per whole token.
interface IPriceOracle {
    /// Verify the token and start sampling its price. Returns its pool id.
    function register(address token) external returns (bytes32);
    /// Record a price sample (no-op if the last one is too recent).
    function poke(address token) external;
    /// Price right now.
    function spot(address token) external view returns (uint256);
    /// Time-weighted average over the oracle's window. Reverts until a full window of samples exists.
    function twap(address token) external view returns (uint256);
    /// True once a full window of samples exists.
    function ready(address token) external view returns (bool);
    /// When the token launched (unix seconds).
    function launchTime(address token) external view returns (uint256);
    /// Fully diluted market cap in USD (1e18 = $1): spot price times total supply.
    function marketCap(address token) external view returns (uint256);
}
