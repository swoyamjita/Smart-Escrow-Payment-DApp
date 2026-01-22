const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { readDB, writeDB } = require("./db");

const router = express.Router();

/*
ROLES:
- individual
- parent
- student
*/

router.post("/register", async (req, res) => {
  const { name, username, password, role, parentId } = req.body;

  const db = readDB();

  const exists = db.users.find(u => u.username === username);
  if (exists) return res.status(400).json({ msg: "User already exists" });

  const hash = await bcrypt.hash(password, 10);

  const user = {
    id: Date.now().toString(),
    name,
    username,
    password: hash,
    role,
    parentId: parentId || null
  };

  db.users.push(user);
  writeDB(db);

  res.json({ msg: "User registered", user: { id: user.id, role: user.role } });
});

router.post("/login", async (req, res) => {
  const { username, password } = req.body;
  const db = readDB();

  const user = db.users.find(u => u.username === username);
  if (!user) return res.status(400).json({ msg: "Invalid credentials" });

  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(400).json({ msg: "Invalid credentials" });

  const token = jwt.sign(
    { id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "1d" }
  );

  res.json({ token, role: user.role, id: user.id });
});

module.exports = router;
