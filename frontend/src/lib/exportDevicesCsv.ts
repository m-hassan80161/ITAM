import type { ExportDevice, StorageVolumeDto } from "./api.ts";
import {
  capacitySourceLabel,
  diskCapacityText,
  formatLegacyGibibytes,
  storageDisplayLabel,
  volumeAssociationLabel,
  volumeDriveLabel,
  volumeFreeText,
} from "./storageLabels.ts";
import { ipv4AddressesForDisplay } from "./ipAddressDisplay.ts";

function csvCell(value: string | number | null | undefined) {
  let text = String(value ?? "");
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildInventoryDevicesCsv(devices: ExportDevice[]): string {
  const rows = [
    [
      "اسم الجهاز", "عناوين IP", "نوع الجهاز", "النطاق", "الفرع", "نظام التشغيل", "إصدار النظام", "بنية النظام",
      "المعالج", "أنوية المعالج", "مسارات المعالجة", "سرعة المعالج MHz", "معمارية المعالج",
      "الشركة المصنّعة للوحة الأم", "طراز اللوحة الأم", "الرقم التسلسلي للوحة الأم", "الذاكرة", "وحدات التخزين",
      "الشاشات", "آخر ظهور",
    ],
    ...devices.map((device) => [
      device.computerName,
      ipv4AddressesForDisplay(device.ipAddresses).join("; "),
      device.formFactor,
      device.domain,
      device.branch,
      device.osName,
      device.osVersion,
      device.osBuild,
      device.cpu?.model,
      device.cpu?.cores,
      device.cpu?.threads,
      device.cpu?.clockSpeedMhz,
      device.cpu?.architecture,
      device.motherboard?.manufacturer,
      device.motherboard?.model,
      device.motherboard?.serialNumber,
      device.ramModules.map((ram) => `${ram.capacityGb}GB ${ram.speedMhz}MHz${ram.slot ? ` (${ram.slot})` : ""}`).join("; "),
      device.disks
        .map((disk) => {
          const parts = [storageDisplayLabel(disk, false)];
          const capacity = diskCapacityText(disk, false);
          if (capacity) parts.push(`${capacity.text} (${capacitySourceLabel(capacity.source, false)})`);
          const linkedVolumes = disk.volumes ?? [];
          for (const volume of linkedVolumes) {
            const free = volumeFreeText(volume);
            parts.push([
              volumeDriveLabel(volume) ?? volume.fileSystem ?? "volume",
              free ? `free ${free}` : "free unknown",
              volumeAssociationLabel(volume, false),
            ].filter(Boolean).join(" · "));
          }
          if (linkedVolumes.length === 0) {
            const aggregateFree = formatLegacyGibibytes(disk.freeSpaceGb);
            if (aggregateFree) parts.push(`free ${aggregateFree}`);
          }
          if (disk.associationStatus === "UNASSOCIATED") parts.push("physical device without an OS disk");
          return parts.join(" · ");
        })
        .concat(
          (device.storageVolumes ?? []).map((volume: StorageVolumeDto) => {
            const free = volumeFreeText(volume);
            return [
              volumeDriveLabel(volume) ?? volume.fileSystem ?? "volume",
              free ? `free ${free}` : "free unknown",
              volumeAssociationLabel(volume, false) ?? "not linked to a disk",
            ].filter(Boolean).join(" · ");
          }),
        )
        .join("; "),
      device.components.map((monitor) =>
        [monitor.name, monitor.manufacturer, monitor.model, monitor.sizeInches ? `${monitor.sizeInches}"` : "", monitor.details]
          .filter(Boolean)
          .join(" "),
      ).join("; "),
      new Date(device.lastSeenAt).toISOString(),
    ]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

export function downloadInventoryDevicesCsv(devices: ExportDevice[]) {
  const content = buildInventoryDevicesCsv(devices);
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "devices-by-branch.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
