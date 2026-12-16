import { query } from "./db";
import { todayISO } from "./dates";

export type PlatformStats = {
  activeDonations: number;
  itemsOffered: number;
  itemsGivenAway: number;
  donors: number;
  recipients: number;
  completedCollections: number;
};

/** Public headline numbers for the homepage. */
export async function getPlatformStats(): Promise<PlatformStats> {
  const today = todayISO();
  const [r] = await query<{
    active: number; offered: number; given: number; donors: number; recipients: number; completed: number;
  }>(
    `SELECT
       (SELECT count(*)::int FROM donations WHERE status = 'active' AND (collection_deadline IS NULL OR collection_deadline >= $1::date)) AS active,
       (SELECT coalesce(sum(i.quantity_available), 0)::int FROM donation_items i JOIN donations d ON d.id = i.donation_id
          WHERE d.status = 'active' AND (d.collection_deadline IS NULL OR d.collection_deadline >= $1::date)) AS offered,
       (SELECT coalesce(sum(quantity), 0)::int FROM reserved_quantities WHERE status = 'fulfilled') AS given,
       (SELECT count(*)::int FROM organizations WHERE kind = 'donor' AND deleted_at IS NULL) AS donors,
       (SELECT count(*)::int FROM organizations WHERE kind = 'recipient' AND deleted_at IS NULL) AS recipients,
       (SELECT count(*)::int FROM donation_requests WHERE status = 'completed') AS completed`,
    [today],
  );
  return {
    activeDonations: r.active, itemsOffered: r.offered, itemsGivenAway: r.given, donors: r.donors,
    recipients: r.recipients, completedCollections: r.completed,
  };
}
