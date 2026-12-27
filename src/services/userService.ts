import { eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { users } from "../models/userModel.js";
import { NotFoundError } from "../utils/appError.js";

export async function getUserProfile(userId: bigint) {
  const [user] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      mobileNumber: users.mobileNumber,
      role: users.role,
      isActive: users.isActive,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) throw new NotFoundError("User not found");
  return {
    id: user.id.toString(),
    full_name: user.fullName,
    email: user.email,
    mobile_number: user.mobileNumber,
    role: user.role,
    is_active: user.isActive,
    last_login_at: user.lastLoginAt?.toISOString() ?? null,
    created_at: user.createdAt.toISOString(),
  };
}

export async function updateUserProfile(
  userId: bigint,
  input: { full_name?: string; mobile_number?: string },
) {
  const [updated] = await db
    .update(users)
    .set({
      ...(input.full_name ? { fullName: input.full_name } : {}),
      ...(input.mobile_number ? { mobileNumber: input.mobile_number } : {}),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      mobileNumber: users.mobileNumber,
      role: users.role,
    });

  if (!updated) throw new NotFoundError("User not found");
  return {
    id: updated.id.toString(),
    full_name: updated.fullName,
    email: updated.email,
    mobile_number: updated.mobileNumber,
    role: updated.role,
  };
}
