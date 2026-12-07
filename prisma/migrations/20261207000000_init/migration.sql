-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AuditResult" AS ENUM ('PENDING', 'SUCCESS', 'FAILURE', 'DENIED');

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "actorEmail" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "repo" TEXT,
    "target" TEXT,
    "result" "AuditResult" NOT NULL DEFAULT 'PENDING',
    "detail" TEXT,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_repo_createdAt_idx" ON "AuditLog"("repo", "createdAt");

