import Locker from "../models/Locker.js";
import Transaction from "../models/Transaction.js";

/* ================= CREATE DIGITAL LOCKER ================= */
export const createLocker = async (req, res) => {
  try {
    const { receiver, amount, serviceName } = req.body;

    if (!receiver || !amount || !serviceName) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const locker = await Locker.create({
      sender: req.user._id,
      receiver,
      serviceName,
      amount,
      status: "LOCKED", // funds locked in escrow
    });

    await Transaction.create({
      user: req.user._id,
      type: "LOCKER_CREATE",
      paidTo: receiver,
      amount,
      status: "LOCKED",
    });

    res.status(201).json({
      message: "Digital locker created successfully",
      locker,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= VIEW MY LOCKERS ================= */
export const getMyLockers = async (req, res) => {
  try {
    const lockers = await Locker.find({
      $or: [
        { sender: req.user._id },
        { receiver: req.user._id },
      ],
    }).sort({ createdAt: -1 });

    res.json(lockers);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= RELEASE LOCKER ================= */
export const releaseLocker = async (req, res) => {
  try {
    const { lockerId } = req.params;

    const locker = await Locker.findOne({
      _id: lockerId,
      sender: req.user._id,
    });

    if (!locker) {
      return res.status(404).json({ message: "Locker not found" });
    }

    if (locker.status !== "LOCKED") {
      return res.status(400).json({ message: "Locker already released" });
    }

    locker.status = "RELEASED";
    await locker.save();

    await Transaction.create({
      user: req.user._id,
      type: "LOCKER_RELEASE",
      paidTo: locker.receiver,
      amount: locker.amount,
      status: "SUCCESS",
    });

    res.json({
      message: "Funds released successfully",
      locker,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= CANCEL LOCKER ================= */
export const cancelLocker = async (req, res) => {
  try {
    const { lockerId } = req.params;

    const locker = await Locker.findOne({
      _id: lockerId,
      sender: req.user._id,
    });

    if (!locker) {
      return res.status(404).json({ message: "Locker not found" });
    }

    if (locker.status !== "LOCKED") {
      return res.status(400).json({ message: "Locker cannot be cancelled" });
    }

    locker.status = "CANCELLED";
    await locker.save();

    res.json({
      message: "Locker cancelled and funds returned",
      locker,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
