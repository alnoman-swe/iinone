import { PrismaClient } from "./src/generated/prisma/client.js";
import { PrismaBetterSQLite3 } from "@prisma/adapter-better-sqlite3";

const prisma = new PrismaClient({
  adapter: new PrismaBetterSQLite3({ url: "file:./prisma/dev.db" }),
});

const wanted = [
  { name: "Anwar Kabir", email: "anwar@meghnatex.example", org: "Meghna Textiles Ltd" },
  { name: "Rifat Zaman", email: "rifat@deltasystems.example", org: "Delta Systems Ltd" },
];

for (const w of wanted) {
  const org = await prisma.organization.findFirst({ where: { name: w.org } });
  if (!org) { console.log(`skip ${w.name}: no organisation "${w.org}"`); continue; }
  const user = await prisma.user.upsert({
    where: { email: w.email },
    create: { name: w.name, email: w.email, roles: "CLIENT", organizationId: org.id },
    update: { roles: "CLIENT", organizationId: org.id },
  });
  console.log(`${w.name} -> ${w.org} (${user.id})`);
}
await prisma.$disconnect();
