-- CreateTable
CREATE TABLE "GithubAppCredential" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "appId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "htmlUrl" TEXT NOT NULL,
    "ownerLogin" TEXT NOT NULL,
    "privateKeyEnc" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GithubAppCredential_pkey" PRIMARY KEY ("id")
);

