import mongoose from "mongoose";

// Treat any `$`-prefixed keys coming from user input as literal values, not query operators.
mongoose.set("sanitizeFilter", true);
mongoose.set("strictQuery", true);

export default async function connectDB(uri) {
  await mongoose.connect(uri);
  console.log("✅ MongoDB connected");
}
