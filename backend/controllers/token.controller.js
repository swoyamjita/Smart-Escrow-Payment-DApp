import Student from "../models/Student.js";
import Transaction from "../models/Transaction.js";

/* ================= ISSUE TOKENS TO STUDENT ================= */
export const issueTokens = async (req, res) => {
  try {
    const { studentId, amount } = req.body;

    if (!studentId || !amount) {
      return res.status(400).json({ message: "Student ID and amount required" });
    }

    const student = await Student.findById(studentId);

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    student.tokenBalance += Number(amount);
    await student.save();

    await Transaction.create({
      user: student.user,
      type: "TOKEN_ISSUE",
      amount,
      status: "SUCCESS",
    });

    res.json({
      message: "Tokens issued successfully",
      balance: student.tokenBalance,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= PAY USING TOKENS ================= */
export const spendTokens = async (req, res) => {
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

    student.tokenBalance -= Number(amount);
    await student.save();

    await Transaction.create({
      user: req.user._id,
      type: "TOKEN_SPEND",
      paidTo: shopName,
      amount,
      status: "SUCCESS",
    });

    res.json({
      message: "Payment successful",
      balance: student.tokenBalance,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= GET STUDENT TOKEN SUMMARY ================= */
export const getTokenSummary = async (req, res) => {
  try {
    const student = await Student.findOne({ user: req.user._id });

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    res.json({
      balance: student.tokenBalance,
      activeLockers: student.activeLockers || 0,
      completedLockers: student.completedLockers || 0,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
