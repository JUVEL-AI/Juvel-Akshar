import Link from "next/link";
import LogoutButton from "@/components/LogoutButton";
import CheckPanel from "@/components/CheckPanel";
import { whoFromPage } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function CheckPage() {
  const who = await whoFromPage();
  return (
    <div className="shell">
      <header className="top">
        <div className="brand"><div className="logo">V</div>
          <div><h1>Check calling</h1><div className="sub">Juvel Calling · signed in as {who.user}</div></div></div>
        <div className="chips"><Link href="/" className="cbtn" style={{ textDecoration: "none" }}>← Back to dashboard</Link><LogoutButton /></div>
      </header>
      <CheckPanel />
    </div>
  );
}
