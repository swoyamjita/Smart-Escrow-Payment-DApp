// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Test-only. Plain ERC-20 with public mint (stands in for USDC).
contract MockERC20 is ERC20 {
    uint8 private immutable _dec;

    constructor(string memory n, string memory s, uint8 d) ERC20(n, s) {
        _dec = d;
    }

    function decimals() public view override returns (uint8) {
        return _dec;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// Test-only. Burns 1% on every transfer, like fee-on-transfer tokens.
contract FeeOnTransferToken is ERC20 {
    constructor() ERC20("Fee", "FEE") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 fee = value / 100;
            super._update(from, address(0), fee);
            value -= fee;
        }
        super._update(from, to, value);
    }
}

/// Test-only. Behaves like a smart-contract wallet: can make arbitrary calls and its
/// receive() uses far more than the 2300 gas stipend of transfer()/send().
contract SmartWalletMock {
    uint256 public received;

    receive() external payable {
        received += msg.value; // SSTORE > 2300 gas
    }

    function exec(address target, uint256 value, bytes calldata data) external payable returns (bytes memory) {
        (bool ok, bytes memory ret) = target.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        return ret;
    }
}

interface IWithdraw {
    function withdraw(address token) external;
}

/// Test-only. Tries to re-enter withdraw() from its receive hook.
contract ReentrantWithdrawer {
    IWithdraw public immutable escrow;
    bool public reentered;
    bool public reentrySucceeded;

    constructor(address escrow_) {
        escrow = IWithdraw(escrow_);
    }

    function exec(address target, uint256 value, bytes calldata data) external payable {
        (bool ok, bytes memory ret) = target.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    receive() external payable {
        if (!reentered) {
            reentered = true;
            try escrow.withdraw(address(0)) {
                reentrySucceeded = true;
            } catch {}
        }
    }
}

/// Test-only. Rejects all ETH.
contract RejectingReceiver {
    function exec(address target, bytes calldata data) external {
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }
}
