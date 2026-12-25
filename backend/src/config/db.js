// import express from "express";
import mongoose from "mongoose";
// import dotenv from "dotenv";

// const app = express();

const connectDB = async() =>{
    await mongoose.connect(process.env.MONGO_URI);
    console.log("MongoDB connected successfully");
}

// app.listen(5000,()=>
// console.log(`App is listenong on port ${5000}`);
// );

export default connectDB;