import { isIP } from "net";

// Rate limits are counted per client IP, so the IP must come from a header the client
// can't set. On Vercel that is x-forwarded-for: Vercel overwrites it and doesn't forward
// IPs sent by the client (https://vercel.com/docs/headers/request-headers).
// Other headers, such as x-real-ip or x-vercel-forwarded-for, aren't documented as
// overwritten, so they are ignored. Without Vercel there is no trusted proxy, so every
// request shares one key (fine for local development).
export const LOCAL_CLIENT = "local";
export const UNKNOWN_CLIENT = "unknown";

export function getClientIpFromHeaders(
  headers: Pick<Headers, "get">,
  onVercel: boolean,
): string {
  if (!onVercel) return LOCAL_CLIENT;

  const ip = headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
  return normalizeIp(ip);
}

// IPv6 users usually get a whole /64, so they could rotate addresses within it:
// count the /64 as one client. IPv4-mapped IPv6 addresses count as IPv4.
function normalizeIp(ip: string): string {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) ip = mapped[1];

  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6) return UNKNOWN_CLIENT;

  const [head, tail = ""] = ip.toLowerCase().split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = ip.includes("::") && tail ? tail.split(":") : [];
  const missing = 8 - headGroups.length - tailGroups.length;
  const groups = [...headGroups, ...Array(missing).fill("0"), ...tailGroups];

  return `${groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(":")}::/64`;
}
