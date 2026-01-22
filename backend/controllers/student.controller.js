import Transaction from "../models/Transaction.js";
import Student from "../models/Student.js";

/* ================= GET STUDENT DASHBOARD ================= */
export const getStudentDashboard = async (req, res) => {
  try {
    const student = await Student.findOne({ user: req.user._id });

    if (!student) {
      return res.status(404).json({ message: "Student profile not found" });
    }

    res.json(student);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= PAY USING CAMPUS TOKEN ================= */
export const campusPayment = async (req, res) => {
  try {
    const { shopName, amount } = req.body;

    if (!shopName || !amount) {
      return res.status(400).json({ message: "All fields required" });
    }

    const student = await Student.findOne({ user: req.user._id });

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    if (student.tokenBalance < amount) {
      return res.status(400).json({ message: "Insufficient token balance" });
    }

    student.tokenBalance -= amount;
    await student.save();

    const tx = await Transaction.create({
      user: req.user._id,
      type: "CAMPUS_TOKEN",
      paidTo: shopName,
      amount,
      status: "SUCCESS",
    });

    res.json({
      message: "Payment successful",
      transaction: tx,
      balance: student.tokenBalance,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= PAYMENT HISTORY ================= */
export const getStudentHistory = async (req, res) => {
  try {
    const history = await Transaction.find({
      user: req.user._id,
      type: "CAMPUS_TOKEN",
    }).sort({ createdAt: -1 });

    res.json(history);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
