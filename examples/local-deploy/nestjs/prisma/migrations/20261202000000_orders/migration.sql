-- CreateTable
CREATE TABLE "orders" (
    "id" SERIAL NOT NULL,
    "item" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);
