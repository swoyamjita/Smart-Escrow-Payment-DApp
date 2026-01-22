// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract CampusToken is ERC20, Ownable {

    constructor() ERC20("CampusToken", "CAMP") Ownable(msg.sender) {
        _mint(msg.sender, 1_000_000 * 10 ** decimals());
    }

    function mintTo(address student, uint256 amount) external onlyOwner {
        _mint(student, amount);
    }
}
