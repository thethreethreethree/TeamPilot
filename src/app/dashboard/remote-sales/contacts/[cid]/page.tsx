import { RemoteContact } from "@/components/remote-sales/RemoteContact";

/** Remote Sales → one contact (gap C-ACCT-13): who they are, their deals, their calls and changes, and notes. */
export default async function RemoteSalesContactPage({ params }: { params: Promise<{ cid: string }> }) {
  const { cid } = await params;
  return <RemoteContact id={cid} />;
}
