// Resolve historical episodes too: current incidents alone disappear on recovery.
// Equal timestamps follow persisted event order, as in operation_current_incidents.
export async function eventEpisode(db,row){
 return db.prepare(`WITH timeline AS (
  SELECT id,at,kind,rowid AS ordinal,sum(kind='recovered') OVER(ORDER BY at,rowid ROWS UNBOUNDED PRECEDING) AS episode
  FROM operation_events WHERE device_id=? AND code=? AND target=? AND kind IN ('error','recovered')
 ), anchor AS (SELECT *,episode-(kind='recovered') AS error_episode FROM timeline WHERE id=?),
 errors AS (SELECT e.* FROM timeline e JOIN anchor a ON e.episode=a.error_episode WHERE e.kind='error')
 SELECT e.id AS episode_id,e.at AS first_at,
  (SELECT a.telegram_id FROM errors x JOIN operation_alerts a ON a.device_id=? AND a.event_id=x.id WHERE a.telegram_id IS NOT NULL ORDER BY x.at,x.ordinal LIMIT 1) AS telegram_id,
  (SELECT count(*) FROM errors x JOIN operation_alerts a ON a.device_id=? AND a.event_id=x.id WHERE a.state='pending') AS pending
 FROM errors e ORDER BY e.at,e.ordinal LIMIT 1`).bind(row.device_id,row.code,row.target,row.event_id,row.device_id,row.device_id).first();
}
