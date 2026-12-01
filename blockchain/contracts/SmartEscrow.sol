// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title SmartEscrow
 * @notice Two-party escrow with a neutral arbiter, for ETH or allow-listed ERC-20 tokens (e.g. USDC).
 *
 * Lifecycle
 *   Funded ──markDelivered──▶ Delivered ──release / claim after review──▶ Released
 *     │                          │
 *     │ refund after deadline    └──dispute──▶ Disputed ──resolve──▶ Resolved
 *     ▼
 *   Refunded  (also reachable via cancelByReceiver from Funded or Delivered)
 *
 * Rules that protect both sides
 *   - The sender can release at any time while the escrow is open.
 *   - Once the receiver marks the work delivered, the sender has `reviewPeriod` to release or
 *     dispute. If the sender does nothing, the receiver can `claim` the funds.
 *   - The sender can only take a refund if the work was NOT marked delivered by `deliveryDeadline`.
 *   - Either party can open a dispute while the escrow is open and its current window hasn't expired.
 *     The arbiter splits the funds (minus a fee capped at 10%). If the arbiter is unresponsive for
 *     DISPUTE_TIMEOUT, the owner (intended to be a multisig) can resolve instead, with no fee.
 *
 * Payouts use the pull-payment pattern: funds are credited and each party calls `withdraw`.
 * A reverting or gas-hungry recipient (e.g. a smart-contract wallet) can therefore never block
 * an escrow from settling.
 */
contract SmartEscrow is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ─────────────────────────── Types ───────────────────────────

    enum Status {
        None, // escrow does not exist
        Funded,
        Delivered,
        Disputed,
        Released,
        Refunded,
        Resolved
    }

    struct Escrow {
        address sender;
        address receiver;
        address arbiter;
        address token; // address(0) = native ETH
        uint256 amount;
        uint64 deliveryDeadline; // receiver must mark delivered by this time
        uint64 reviewPeriod; // seconds the sender has to review after delivery
        uint64 reviewDeadline; // set when delivered
        uint64 disputedAt; // set when disputed
        uint16 arbiterFeeBps; // snapshot of the fee at creation
        Status status;
    }

    // ───────────────────────── Constants ─────────────────────────

    address public constant ETH = address(0);
    uint256 public constant BPS = 10_000;
    uint16 public constant MAX_ARBITER_FEE_BPS = 1_000; // 10%
    uint64 public constant MIN_DELIVERY_DURATION = 1 hours;
    uint64 public constant MAX_DELIVERY_DURATION = 365 days;
    uint64 public constant MIN_REVIEW_PERIOD = 1 days;
    uint64 public constant MAX_REVIEW_PERIOD = 30 days;
    uint64 public constant DISPUTE_TIMEOUT = 30 days;

    // ─────────────────────────── Storage ──────────────────────────

    uint256 public escrowCount;
    mapping(uint256 => Escrow) private _escrows;

    /// @notice token => account => amount that account can withdraw
    mapping(address => mapping(address => uint256)) public withdrawable;

    /// @notice ERC-20 tokens that can be escrowed. ETH is always allowed.
    mapping(address => bool) public allowedTokens;

    /// @notice Per-escrow deposit cap per token (address(0) = ETH). 0 means no cap.
    /// @dev Used for a guarded mainnet launch: start low, raise as confidence grows.
    mapping(address => uint256) public maxEscrowAmount;

    /// @notice Used when the sender does not pick an arbiter.
    address public defaultArbiter;

    /// @notice Arbiter fee in basis points, snapshotted into each new escrow.
    uint16 public arbiterFeeBps;

    // ─────────────────────────── Events ───────────────────────────

    event EscrowCreated(
        uint256 indexed id,
        address indexed sender,
        address indexed receiver,
        address arbiter,
        address token,
        uint256 amount,
        uint64 deliveryDeadline,
        uint64 reviewPeriod
    );
    event Delivered(uint256 indexed id, uint64 reviewDeadline);
    event Released(uint256 indexed id, address indexed by);
    event Refunded(uint256 indexed id, address indexed by);
    event Disputed(uint256 indexed id, address indexed by);
    event Resolved(uint256 indexed id, address indexed by, uint256 toReceiver, uint256 toSender, uint256 fee);
    event Withdrawn(address indexed token, address indexed account, uint256 amount);
    event TokenAllowed(address indexed token, bool allowed);
    event MaxEscrowAmountSet(address indexed token, uint256 maxAmount);
    event DefaultArbiterSet(address indexed arbiter);
    event ArbiterFeeSet(uint16 feeBps);

    // ─────────────────────────── Errors ───────────────────────────

    error ZeroAddress();
    error InvalidParties();
    error InvalidAmount();
    error InvalidDuration();
    error InvalidReviewPeriod();
    error InvalidFee();
    error InvalidShare();
    error TokenNotAllowed(address token);
    error AmountAboveCap(uint256 cap);
    error UnsupportedTokenTransfer();
    error EscrowNotFound(uint256 id);
    error WrongStatus(uint256 id, Status status);
    error NotAuthorized();
    error TooEarly();
    error TooLate();
    error NothingToWithdraw();
    error EthTransferFailed();

    // ───────────────────────── Constructor ────────────────────────

    constructor(address initialOwner, address defaultArbiter_, uint16 arbiterFeeBps_) Ownable(initialOwner) {
        _setDefaultArbiter(defaultArbiter_);
        _setArbiterFee(arbiterFeeBps_);
    }

    // ───────────────────────── Escrow flow ────────────────────────

    /**
     * @notice Lock funds for `receiver`.
     * @param receiver         Who gets paid when the work is accepted.
     * @param arbiter          Who settles disputes. address(0) = use `defaultArbiter`.
     * @param token            ERC-20 to escrow, or address(0) for ETH.
     * @param amount           Amount to escrow. For ETH it must equal msg.value.
     * @param deliveryDuration Seconds from now the receiver has to mark the work delivered.
     * @param reviewPeriod     Seconds the sender has to review after delivery.
     */
    function createEscrow(
        address receiver,
        address arbiter,
        address token,
        uint256 amount,
        uint64 deliveryDuration,
        uint64 reviewPeriod
    ) external payable whenNotPaused nonReentrant returns (uint256 id) {
        if (receiver == address(0)) revert ZeroAddress();
        if (arbiter == address(0)) arbiter = defaultArbiter;
        if (arbiter == address(0)) revert ZeroAddress();
        if (receiver == msg.sender || arbiter == msg.sender || arbiter == receiver) revert InvalidParties();
        if (amount == 0) revert InvalidAmount();
        uint256 cap = maxEscrowAmount[token];
        if (cap != 0 && amount > cap) revert AmountAboveCap(cap);
        if (deliveryDuration < MIN_DELIVERY_DURATION || deliveryDuration > MAX_DELIVERY_DURATION) {
            revert InvalidDuration();
        }
        if (reviewPeriod < MIN_REVIEW_PERIOD || reviewPeriod > MAX_REVIEW_PERIOD) revert InvalidReviewPeriod();

        if (token == ETH) {
            if (msg.value != amount) revert InvalidAmount();
        } else {
            if (msg.value != 0) revert InvalidAmount();
            if (!allowedTokens[token]) revert TokenNotAllowed(token);
            uint256 before = IERC20(token).balanceOf(address(this));
            IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
            // Reject fee-on-transfer / rebasing tokens: we must hold exactly what we owe.
            if (IERC20(token).balanceOf(address(this)) - before != amount) revert UnsupportedTokenTransfer();
        }

        id = ++escrowCount;
        uint64 deadline = uint64(block.timestamp) + deliveryDuration;
        _escrows[id] = Escrow({
            sender: msg.sender,
            receiver: receiver,
            arbiter: arbiter,
            token: token,
            amount: amount,
            deliveryDeadline: deadline,
            reviewPeriod: reviewPeriod,
            reviewDeadline: 0,
            disputedAt: 0,
            arbiterFeeBps: arbiterFeeBps,
            status: Status.Funded
        });

        emit EscrowCreated(id, msg.sender, receiver, arbiter, token, amount, deadline, reviewPeriod);
    }

    /// @notice Receiver marks the work as delivered, starting the sender's review window.
    function markDelivered(uint256 id) external {
        Escrow storage e = _get(id);
        if (msg.sender != e.receiver) revert NotAuthorized();
        _requireStatus(id, e, Status.Funded);
        if (block.timestamp > e.deliveryDeadline) revert TooLate();

        uint64 reviewDeadline = uint64(block.timestamp) + e.reviewPeriod;
        e.reviewDeadline = reviewDeadline;
        e.status = Status.Delivered;
        emit Delivered(id, reviewDeadline);
    }

    /// @notice Sender accepts the work (or simply chooses to pay) and releases the funds.
    function release(uint256 id) external {
        Escrow storage e = _get(id);
        if (msg.sender != e.sender) revert NotAuthorized();
        if (e.status != Status.Funded && e.status != Status.Delivered) revert WrongStatus(id, e.status);

        e.status = Status.Released;
        _credit(e.token, e.receiver, e.amount);
        emit Released(id, msg.sender);
    }

    /// @notice Receiver claims the funds after the sender let the review window pass.
    function claim(uint256 id) external {
        Escrow storage e = _get(id);
        if (msg.sender != e.receiver) revert NotAuthorized();
        _requireStatus(id, e, Status.Delivered);
        if (block.timestamp <= e.reviewDeadline) revert TooEarly();

        e.status = Status.Released;
        _credit(e.token, e.receiver, e.amount);
        emit Released(id, msg.sender);
    }

    /// @notice Sender takes a refund because the work was not delivered in time.
    function refund(uint256 id) external {
        Escrow storage e = _get(id);
        if (msg.sender != e.sender) revert NotAuthorized();
        _requireStatus(id, e, Status.Funded);
        if (block.timestamp <= e.deliveryDeadline) revert TooEarly();

        e.status = Status.Refunded;
        _credit(e.token, e.sender, e.amount);
        emit Refunded(id, msg.sender);
    }

    /// @notice Receiver backs out and returns the funds to the sender.
    function cancelByReceiver(uint256 id) external {
        Escrow storage e = _get(id);
        if (msg.sender != e.receiver) revert NotAuthorized();
        if (e.status != Status.Funded && e.status != Status.Delivered) revert WrongStatus(id, e.status);

        e.status = Status.Refunded;
        _credit(e.token, e.sender, e.amount);
        emit Refunded(id, msg.sender);
    }

    /**
     * @notice Either party escalates to the arbiter. Only possible while the current window is open,
     *         so a party can't block the other's timeout-based claim or refund after the fact.
     */
    function dispute(uint256 id) external {
        Escrow storage e = _get(id);
        if (msg.sender != e.sender && msg.sender != e.receiver) revert NotAuthorized();
        if (e.status == Status.Funded) {
            if (block.timestamp > e.deliveryDeadline) revert TooLate();
        } else if (e.status == Status.Delivered) {
            if (block.timestamp > e.reviewDeadline) revert TooLate();
        } else {
            revert WrongStatus(id, e.status);
        }

        e.status = Status.Disputed;
        e.disputedAt = uint64(block.timestamp);
        emit Disputed(id, msg.sender);
    }

    /**
     * @notice Settle a dispute.
     * @param receiverShareBps Share of the amount (after the arbiter fee) that goes to the receiver.
     *        The rest goes back to the sender.
     * @dev Callable by the arbiter, or by the owner once DISPUTE_TIMEOUT has passed (no fee then).
     */
    function resolve(uint256 id, uint16 receiverShareBps) external {
        Escrow storage e = _get(id);
        _requireStatus(id, e, Status.Disputed);
        if (receiverShareBps > BPS) revert InvalidShare();

        uint256 fee = 0; // owner fallback takes no fee
        if (msg.sender == e.arbiter) {
            fee = (e.amount * e.arbiterFeeBps) / BPS;
        } else if (msg.sender == owner()) {
            if (block.timestamp <= uint256(e.disputedAt) + DISPUTE_TIMEOUT) revert TooEarly();
        } else {
            revert NotAuthorized();
        }

        uint256 distributable = e.amount - fee;
        uint256 toReceiver = (distributable * receiverShareBps) / BPS;
        uint256 toSender = distributable - toReceiver;

        e.status = Status.Resolved;
        if (fee > 0) _credit(e.token, e.arbiter, fee);
        if (toReceiver > 0) _credit(e.token, e.receiver, toReceiver);
        if (toSender > 0) _credit(e.token, e.sender, toSender);
        emit Resolved(id, msg.sender, toReceiver, toSender, fee);
    }

    /// @notice Withdraw everything credited to the caller in `token` (address(0) for ETH).
    /// @dev Deliberately not paused: users must always be able to get their money out.
    function withdraw(address token) external nonReentrant {
        uint256 amount = withdrawable[token][msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        withdrawable[token][msg.sender] = 0;

        if (token == ETH) {
            (bool ok,) = payable(msg.sender).call{value: amount}("");
            if (!ok) revert EthTransferFailed();
        } else {
            IERC20(token).safeTransfer(msg.sender, amount);
        }
        emit Withdrawn(token, msg.sender, amount);
    }

    // ─────────────────────────── Views ────────────────────────────

    function getEscrow(uint256 id) external view returns (Escrow memory) {
        return _escrows[id];
    }

    // ─────────────────────────── Admin ────────────────────────────

    function setTokenAllowed(address token, bool allowed) external onlyOwner {
        if (token == ETH) revert ZeroAddress();
        allowedTokens[token] = allowed;
        emit TokenAllowed(token, allowed);
    }

    /// @notice Set the largest amount a single escrow may hold in `token` (address(0) = ETH). 0 removes the cap.
    /// @dev Only affects new escrows.
    function setMaxEscrowAmount(address token, uint256 maxAmount) external onlyOwner {
        maxEscrowAmount[token] = maxAmount;
        emit MaxEscrowAmountSet(token, maxAmount);
    }

    function setDefaultArbiter(address arbiter) external onlyOwner {
        _setDefaultArbiter(arbiter);
    }

    /// @notice Only affects escrows created afterwards.
    function setArbiterFee(uint16 feeBps) external onlyOwner {
        _setArbiterFee(feeBps);
    }

    /// @notice Stops new escrows. Existing escrows and withdrawals keep working.
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ────────────────────────── Internals ─────────────────────────

    function _get(uint256 id) private view returns (Escrow storage e) {
        e = _escrows[id];
        if (e.status == Status.None) revert EscrowNotFound(id);
    }

    function _requireStatus(uint256 id, Escrow storage e, Status expected) private view {
        if (e.status != expected) revert WrongStatus(id, e.status);
    }

    function _credit(address token, address to, uint256 amount) private {
        withdrawable[token][to] += amount;
    }

    function _setDefaultArbiter(address arbiter) private {
        defaultArbiter = arbiter; // may be zero: then every escrow must name its own arbiter
        emit DefaultArbiterSet(arbiter);
    }

    function _setArbiterFee(uint16 feeBps) private {
        if (feeBps > MAX_ARBITER_FEE_BPS) revert InvalidFee();
        arbiterFeeBps = feeBps;
        emit ArbiterFeeSet(feeBps);
    }
}
