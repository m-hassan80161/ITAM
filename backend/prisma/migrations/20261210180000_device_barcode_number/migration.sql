-- Assign existing devices a unique number and generate one for each new device.
ALTER TABLE "Device" ADD COLUMN "barcodeNumber" SERIAL NOT NULL;
CREATE UNIQUE INDEX "Device_barcodeNumber_key" ON "Device"("barcodeNumber");
