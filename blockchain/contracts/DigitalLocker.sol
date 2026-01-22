// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/*
Digital Locker (Escrow Contract)

- Sender locks money for a service
- Receiver gets paid only after sender confirms
- If time expires, sender gets refund
- Works for students and individuals
*/

contract DigitalLocker {

    enum Status { LOCKED, RELEASED, REFUNDED }

    struct Locker {
        address sender;
        address receiver;
        uint256 amount;
        uint256 deadline;
        Status status;
    }

    uint256 public lockerCount;
    mapping(uint256 => Locker) public lockers;

    event LockerCreated(uint256 id, address sender, address receiver, uint256 amount, uint256 deadline);
    event LockerReleased(uint256 id);
    event LockerRefunded(uint256 id);

    // 1️⃣ Create a new locker (lock money)
    function createLocker(address _receiver, uint256 _duration) external payable {
        require(msg.value > 0, "Amount must be > 0");

        lockerCount++;

        lockers[lockerCount] = Locker({
            sender: msg.sender,
            receiver: _receiver,
            amount: msg.value,
            deadline: block.timestamp + _duration,
            status: Status.LOCKED
        });

        emit LockerCreated(lockerCount, msg.sender, _receiver, msg.value, block.timestamp + _duration);
    }

    // 2️⃣ Sender confirms work done → release funds
    function confirmDone(uint256 _id) external {
        Locker storage l = lockers[_id];
        require(msg.sender == l.sender, "Only sender can confirm");
        require(l.status == Status.LOCKED, "Locker already closed");

        l.status = Status.RELEASED;
        payable(l.receiver).transfer(l.amount);

        emit LockerReleased(_id);
    }

    // 3️⃣ Anyone can refund after deadline
    function refund(uint256 _id) external {
        Locker storage l = lockers[_id];
        require(block.timestamp > l.deadline, "Not expired yet");
        require(l.status == Status.LOCKED, "Locker already closed");

        l.status = Status.REFUNDED;
        payable(l.sender).transfer(l.amount);

        emit LockerRefunded(_id);
    }
}
