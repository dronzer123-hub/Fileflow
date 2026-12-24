import mongoose, { Schema } from "mongoose";

// What a user's correction taught: "this tax ID (or this wrong reading) means this vendor"
const vendorHintSchema = new Schema(
    {
        owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
        key: { type: String, required: true, maxlength: 220 }, // "tax:27abcde..." or "name:wrong reading"
        vendorName: { type: String, required: true, maxlength: 200 },
        // two different vendors were given for the same key: it identifies nothing, so it is not used
        conflicted: { type: Boolean, default: false },
    },
    { timestamps: true }
);

vendorHintSchema.index({ owner: 1, key: 1 }, { unique: true });

export const VendorHint = mongoose.model("VendorHint", vendorHintSchema);
