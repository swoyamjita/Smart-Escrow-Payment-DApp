import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { SiweMessage } from "siwe";
import connectDB from "../config/db.js";
import { loadEnv } from "../config/env.js";
import { createApp } from "../app.js";

let mongod;

export async function startDb() {
  mongod = await MongoMemoryServer.create();
  await connectDB(mongod.getUri("test"));
  await Promise.all(mongoose.modelNames().map((n) => mongoose.model(n).init())); // build unique indexes
}

export async function stopDb() {
  await mongoose.disconnect();
  await mongod?.stop();
}

export async function resetDb() {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
}

export function testEnv(overrides = {}) {
  return loadEnv({
    NODE_ENV: "test",
    MONGO_URI: "mongodb://unused-in-tests",
    JWT_SECRET: "test-secret-".padEnd(48, "x"),
    AUTH_RATE_LIMIT: "1000",
    CORS_ORIGINS: "http://localhost:3000",
    SIWE_DOMAIN: "localhost:3000",
    ...overrides,
  });
}

export const makeApp = (envOverrides, opts) => createApp(testEnv(envOverrides), opts);

export async function registerUser(app, username, role = "individual", password = "correct-horse-battery") {
  const res = await request(app).post("/api/auth/register").send({ username, password, role });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token, user: res.body.user, auth: { Authorization: `Bearer ${res.body.token}` } };
}

export async function siweMessage(app, wallet, { domain = "localhost:3000", chainId = 31337 } = {}) {
  const { body } = await request(app).get("/api/auth/siwe/nonce");
  const message = new SiweMessage({
    domain,
    address: wallet.address,
    statement: "Sign in to Smart Escrow",
    uri: `http://${domain}`,
    version: "1",
    chainId,
    nonce: body.nonce,
  }).prepareMessage();
  return { message, signature: await wallet.signMessage(message) };
}

export async function siweLogin(app, wallet, opts) {
  const res = await request(app).post("/api/auth/siwe/verify").send(await siweMessage(app, wallet, opts));
  if (res.status >= 300) throw new Error(`siwe failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token, user: res.body.user, auth: { Authorization: `Bearer ${res.body.token}` } };
}
