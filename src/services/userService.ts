import { asc, eq } from "drizzle-orm";
import { db } from "../config/db.js";
import { users } from "../models/userModel.js";
import { NotFoundError } from "../utils/appError.js";

export async function listAllUsers() {
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      mobileNumber: users.mobileNumber,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(asc(users.id));

  return rows.map((user) => ({
    id: user.id.toString(),
    username: user.username,
    email: user.email,
    mobile_number: user.mobileNumber,
    last_login_at: user.lastLoginAt?.toISOString() ?? null,
    created_at: user.createdAt.toISOString(),
  }));
}

export async function getUserProfile(userId: bigint) {
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      mobileNumber: users.mobileNumber,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!user) throw new NotFoundError("User not found");
  return {
    id: user.id.toString(),
    username: user.username,
    email: user.email,
    mobile_number: user.mobileNumber,
    last_login_at: user.lastLoginAt?.toISOString() ?? null,
    created_at: user.createdAt.toISOString(),
  };
}

export async function updateUserProfile(
  userId: bigint,
  input: { username?: string; mobile_number?: string },
) {
  const [updated] = await db
    .update(users)
    .set({
      ...(input.username ? { username: input.username } : {}),
      ...(input.mobile_number ? { mobileNumber: input.mobile_number } : {}),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      username: users.username,
      email: users.email,
      mobileNumber: users.mobileNumber,
    });

  if (!updated) throw new NotFoundError("User not found");
  return {
    id: updated.id.toString(),
    username: updated.username,
    email: updated.email,
    mobile_number: updated.mobileNumber,
  };
}
