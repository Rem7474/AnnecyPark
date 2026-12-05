/**
 * Supprime les relevés enregistrés pendant un gel du flux : à partir de --since,
 * tant que les valeurs restent identiques à celles du premier relevé.
 * S'arrête au premier changement. Simulation par défaut, --apply pour supprimer
 * (une sauvegarde de la base est créée avant).
 *
 * Fonctionne aussi dans le conteneur via l'entrée standard :
 *   docker exec -i annecy-park node - --since=<ISO> < scripts/purge-frozen-samples.js
 */
const path = require('path');
const { createRequire } = require('module');

const Database = createRequire(path.join(process.cwd(), 'package.json'))('better-sqlite3');

async function main() {
  const args = process.argv.slice(2);
  const since = args.find((a) => a.startsWith('--since='))?.slice('--since='.length);
  const apply = args.includes('--apply');
  if (!since || !Number.isFinite(Date.parse(since))) {
    throw new Error('Paramètre requis : --since=AAAA-MM-JJTHH:MM:SSZ');
  }

  const dbPath = process.env.SQLITE_PATH || path.join(process.cwd(), 'data', 'parking_history.db');
  const db = new Database(dbPath, { fileMustExist: true });
  db.pragma('busy_timeout = 5000');

  try {
    const rows = db.prepare(`
      SELECT id, sampled_at, parking_key, available FROM parking_samples
      WHERE sampled_at >= ? ORDER BY sampled_at ASC, id ASC
    `).all(new Date(since).toISOString());

    const reference = new Map();
    let end = rows.findIndex((row) => {
      if (!reference.has(row.parking_key)) {
        reference.set(row.parking_key, row.available);
      }
      return reference.get(row.parking_key) !== row.available;
    });
    if (end === -1) {
      end = rows.length;
    } else {
      // Ne pas entamer le relevé qui contient le premier changement.
      const changedAt = rows[end].sampled_at;
      end = rows.findIndex((row) => row.sampled_at === changedAt);
    }
    const frozen = rows.slice(0, end);

    console.log(`Base : ${dbPath}`);
    if (!frozen.length) {
      console.log('Aucun relevé à supprimer.');
      return;
    }
    console.log(`Valeurs figées : ${JSON.stringify(Object.fromEntries(reference))}`);
    console.log(`${frozen.length} ligne(s) du ${frozen[0].sampled_at} au ${frozen.at(-1).sampled_at}`);
    console.log(`${rows.length - frozen.length} ligne(s) postérieure(s) conservée(s).`);

    if (!apply) {
      console.log('Simulation : rien n\'a été supprimé. Relancez avec --apply.');
      return;
    }

    const backupPath = `${dbPath}.${Date.now()}.bak`;
    await db.backup(backupPath);
    console.log(`Sauvegarde : ${backupPath}`);

    const remove = db.prepare('DELETE FROM parking_samples WHERE id = ?');
    db.transaction(() => frozen.forEach((row) => remove.run(row.id)))();
    console.log(`${frozen.length} ligne(s) supprimée(s). Redémarrez l'application pour vider ses caches.`);
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
