#!/usr/bin/env node
/**
 * Usage (run INSIDE the app container or with the same DATABASE_URL):
 *   node scripts/create-superadmin.mjs admin@example.com "YourPassword123" "Super Admin"
 *
 * Or on the VPS:
 *   docker compose -f docker-compose.prod.yml exec app \
 *     node scripts/create-superadmin.mjs admin@example.com "YourPassword123" "Super Admin"
 */

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const [, , email, password, name = "Super Admin"] = process.argv;

if (!email || !password) {
  console.error("Usage: node scripts/create-superadmin.mjs <email> <password> [name]");
  process.exit(1);
}

const prisma = new PrismaClient();

try {
  const existing = await prisma.user.findFirst({ where: { email, role: "SUPERADMIN" } });
  if (existing) {
    console.log(`SUPERADMIN with email ${email} already exists (id: ${existing.id}). Updating password...`);
    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.user.update({ where: { id: existing.id }, data: { passwordHash } });
    console.log("Password updated.");
  } else {
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name,
        role: "SUPERADMIN",
        status: "ACTIVE",
        perms: {},
      },
    });
    console.log(`Created SUPERADMIN: ${user.email} (id: ${user.id})`);
  }
} finally {
  await prisma.$disconnect();
}
