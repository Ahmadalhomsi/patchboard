-- CreateEnum
CREATE TYPE "RepoPriority" AS ENUM ('HIGH', 'NORMAL', 'LOW');

-- CreateTable
CREATE TABLE "RepoSetting" (
    "fullName" TEXT NOT NULL,
    "tracked" BOOLEAN NOT NULL DEFAULT true,
    "priority" "RepoPriority" NOT NULL DEFAULT 'NORMAL',
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RepoSetting_pkey" PRIMARY KEY ("fullName")
);

-- CreateTable
CREATE TABLE "BoardSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "trackNewRepos" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardSettings_pkey" PRIMARY KEY ("id")
);
