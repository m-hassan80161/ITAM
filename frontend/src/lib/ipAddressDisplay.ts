function isIpv4Address(value: string): boolean {
  const octets = value.trim().split(".");
  return octets.length === 4 && octets.every((octet) => {
    if (!/^\d{1,3}$/.test(octet)) return false;
    const number = Number(octet);
    return number >= 0 && number <= 255;
  });
}

export function ipv4AddressesForDisplay(
  addresses: readonly string[] | null | undefined,
): string[] {
  return (addresses ?? [])
    .map((address) => address.trim())
    .filter((address) => isIpv4Address(address));
}
