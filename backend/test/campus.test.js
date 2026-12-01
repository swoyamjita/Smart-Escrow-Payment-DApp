import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import Transaction from "../models/Transaction.js";
import { makeApp, registerUser, resetDb, startDb, stopDb } from "./helpers.js";

describe("parent / student campus wallet", () => {
  let app;
  before(async () => {
    await startDb();
    app = makeApp();
  });
  after(stopDb);
  beforeEach(resetDb);

  async function linkedPair() {
    const parent = await registerUser(app, "parent1", "parent");
    const student = await registerUser(app, "student1", "student");
    const { body: invite } = await request(app).post("/api/parent/invites").set(parent.auth);
    const link = await request(app).post("/api/student/link").set(student.auth).send({ code: invite.code });
    assert.equal(link.status, 200);
    const { body } = await request(app).get("/api/parent/students").set(parent.auth);
    return { parent, student, studentId: body.students[0]._id, invite };
  }

  it("parent invites, student links, parent tops up, student pays", async () => {
    const { parent, student, studentId } = await linkedPair();
    const top = await request(app).post(`/api/parent/students/${studentId}/topup`).set(parent.auth).send({ amount: 50000 });
    assert.equal(top.status, 200);
    assert.equal(top.body.balance, 50000);

    const pay = await request(app).post("/api/student/pay").set(student.auth).send({ merchant: "Canteen", amount: 12050 });
    assert.equal(pay.status, 200);
    assert.equal(pay.body.balance, 37950);

    const hist = await request(app).get(`/api/parent/students/${studentId}/transactions`).set(parent.auth);
    assert.deepEqual(hist.body.items.map((t) => [t.type, t.amount, t.balanceAfter]), [
      ["CAMPUS_PAYMENT", 12050, 37950],
      ["TOPUP", 50000, 50000],
    ]);
    const mine = await request(app).get("/api/student/transactions").set(student.auth);
    assert.equal(mine.body.items.length, 2);
  });

  it("invite codes are single-use", async () => {
    const { invite } = await linkedPair();
    const other = await registerUser(app, "student2", "student");
    const res = await request(app).post("/api/student/link").set(other.auth).send({ code: invite.code });
    assert.equal(res.status, 400);
  });

  it("a student can only be linked once", async () => {
    const { parent, student } = await linkedPair();
    const { body: invite2 } = await request(app).post("/api/parent/invites").set(parent.auth);
    const res = await request(app).post("/api/student/link").set(student.auth).send({ code: invite2.code });
    assert.equal(res.status, 409);
  });

  it("a parent can't top up or read a student that isn't theirs", async () => {
    const { studentId } = await linkedPair();
    const stranger = await registerUser(app, "parent2", "parent");
    assert.equal((await request(app).post(`/api/parent/students/${studentId}/topup`).set(stranger.auth).send({ amount: 100 })).status, 404);
    assert.equal((await request(app).get(`/api/parent/students/${studentId}/transactions`).set(stranger.auth)).status, 404);
  });

  it("rejects negative, zero, fractional, string and huge amounts", async () => {
    const { parent, student, studentId } = await linkedPair();
    for (const amount of [-100, 0, 10.5, "100", 1e12]) {
      assert.equal((await request(app).post(`/api/parent/students/${studentId}/topup`).set(parent.auth).send({ amount })).status, 400, `topup ${amount}`);
      assert.equal((await request(app).post("/api/student/pay").set(student.auth).send({ merchant: "x", amount })).status, 400, `pay ${amount}`);
    }
  });

  it("insufficient balance is rejected", async () => {
    const { student } = await linkedPair();
    const res = await request(app).post("/api/student/pay").set(student.auth).send({ merchant: "Canteen", amount: 1 });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.message, "Insufficient balance");
  });

  it("20 concurrent payments can't double-spend", async () => {
    const { parent, student, studentId } = await linkedPair();
    await request(app).post(`/api/parent/students/${studentId}/topup`).set(parent.auth).send({ amount: 100 });
    const results = await Promise.all(
      Array.from({ length: 20 }, () => request(app).post("/api/student/pay").set(student.auth).send({ merchant: "Canteen", amount: 60 }))
    );
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    const { body } = await request(app).get("/api/student/dashboard").set(student.auth);
    assert.equal(body.balance, 40);
    assert.equal(await Transaction.countDocuments({ type: "CAMPUS_PAYMENT" }), 1);
  });

  it("invalid ids are 400, not 500", async () => {
    const parent = await registerUser(app, "parent1", "parent");
    const res = await request(app).post("/api/parent/students/not-an-id/topup").set(parent.auth).send({ amount: 1 });
    assert.equal(res.status, 400);
  });
});
