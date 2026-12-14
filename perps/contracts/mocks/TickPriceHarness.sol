// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TickPrice} from "../TickPrice.sol";

contract TickPriceHarness {
    function at(int24 tick) external pure returns (uint160) {
        return TickPrice.sqrtPriceX96(tick);
    }
}
