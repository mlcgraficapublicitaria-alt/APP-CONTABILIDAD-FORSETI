-- A PDF export is reusable only while the exact printable source remains equal.
-- NULL keeps legacy exports invalid so that their next download regenerates them.
ALTER TABLE `InvoicePdfExport`
  ADD COLUMN `sourceFingerprint` CHAR(64) NULL;

CREATE INDEX `InvoicePdfExport_sourceFingerprint_idx`
  ON `InvoicePdfExport`(`sourceFingerprint`);
