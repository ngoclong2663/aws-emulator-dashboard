import type { TSecurityGroup, TSecurityRule } from "./types";

const PORTS: Record<number, string> = {
  22: "SSH",
  25: "SMTP",
  53: "DNS",
  80: "HTTP",
  443: "HTTPS",
  1433: "SQL Server",
  2049: "NFS",
  3306: "MySQL",
  3389: "RDP",
  5432: "PostgreSQL",
  6379: "Redis",
  27017: "MongoDB",
};

type TTraffic = Pick<TSecurityRule, "protocol" | "fromPort" | "toPort">;

/** "HTTPS 443", "TCP 8000–8100", "All traffic". */
export function trafficText({ protocol, fromPort, toPort }: TTraffic): string {
  if (protocol === "-1") return "All traffic";
  if (protocol === "icmp" || protocol === "1") return "ICMP";
  if (protocol === "icmpv6" || protocol === "58") return "ICMPv6";
  const name = { "6": "TCP", "17": "UDP" }[protocol] ?? protocol.toUpperCase();
  if (fromPort === null || toPort === null || (fromPort === 0 && toPort === 65535)) return `All ${name}`;
  if (fromPort !== toPort) return `${name} ${fromPort}–${toPort}`;
  const known = name === "TCP" ? PORTS[fromPort] : undefined;
  return `${known ?? name} ${fromPort}`;
}

/** "anywhere", "this group", "web (sg-…)", or the range itself. */
export function peerText(peer: string, groupId: string, groups: TSecurityGroup[]): string {
  if (peer === "0.0.0.0/0") return "anywhere (IPv4)";
  if (peer === "::/0") return "anywhere (IPv6)";
  if (peer === groupId) return "this group";
  const group = groups.find((g) => g.id === peer);
  return group ? `${group.name} (${peer})` : peer;
}

/** A rule in plain words: "HTTPS 443 from anywhere (IPv4)". */
export function ruleText(rule: TSecurityRule, groupId: string, groups: TSecurityGroup[]): string {
  return `${trafficText(rule)} ${rule.direction === "inbound" ? "from" : "to"} ${peerText(rule.peer, groupId, groups)}`;
}
