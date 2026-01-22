import Student from "../models/Student.js";
import Transaction from "../models/Transaction.js";

/* ================= GET PARENT DASHBOARD ================= */
export const getParentDashboard = async (req, res) => {
  try {
    const students = await Student.find({ parent: req.user._id });

    res.json({
      totalStudents: students.length,
      students,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= ADD TOKENS TO STUDENT ================= */
export const addTokensToStudent = async (req, res) => {
  try {
    const { studentId, amount } = req.body;

    if (!studentId || !amount) {
      return res.status(400).json({ message: "All fields required" });
    }

    const student = await Student.findOne({
      _id: studentId,
      parent: req.user._id,
    });

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    student.tokenBalance += Number(amount);
    await student.save();

    await Transaction.create({
      user: req.user._id,
      type: "PARENT_TOPUP",
      paidTo: student.name,
      amount,
      status: "SUCCESS",
    });

    res.json({
      message: "Tokens added successfully",
      balance: student.tokenBalance,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ================= VIEW STUDENT HISTORY ================= */
export const getStudentHistoryByParent = async (req, res) => {
  try {
    const { studentId } = req.params;

    const student = await Student.findOne({
      _id: studentId,
      parent: req.user._id,
    });

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    const history = await Transaction.find({
      user: student.user,
      type: "CAMPUS_TOKEN",
    }).sort({ createdAt: -1 });

    res.json(history);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
