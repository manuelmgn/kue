import { existsSync } from "node:fs";
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { Pool } from "pg";
import type { BlobMigrationDb } from "@/server/sync/migrate-blob-artwork";

interface CliArgs {
  dryRun: boolean;
  limit: number | undefined;
  concurrency: number;
  includeArtists: boolean;
  includeAlbums: boolean;
  envFile: string | undefined;
  verbose: boolean;
}

function printHelp(): void {
  console.log(`Uso: npm run blob:migrate-artwork -- [opciones]

Migra fotos de artistas (no bloqueadas) y portadas de álbumes legacy en Vercel Blob
hacia URLs externas HTTPS y elimina los blobs antiguos con del() (0 Advanced Operations).

Opciones:
  --dry-run             Simula la migración sin modificar la BD ni borrar blobs
  --limit <n>           Máximo de artistas y álbumes a procesar (útil para probar)
  --concurrency <n>     Peticiones concurrentes (1-10, por defecto: 3)
  --artists-only        Procesar solo artistas
  --albums-only         Procesar solo álbumes
  --env-file <ruta>     Archivo .env a cargar (por defecto: .env.local si existe, si no .env)
  --verbose             Mostrar cada elemento procesado
  -h, --help            Mostrar esta ayuda
`);
}

function parseArgs(argv: string[]): CliArgs {
  let dryRun = false;
  let limit: number | undefined;
  let concurrency = 3;
  let artistsOnly = false;
  let albumsOnly = false;
  let envFile: string | undefined;
  let verbose = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--artists-only") {
      artistsOnly = true;
    } else if (arg === "--albums-only") {
      albumsOnly = true;
    } else if (arg === "--verbose") {
      verbose = true;
    } else if (arg === "--limit") {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error("--limit requiere un entero positivo");
      }
      limit = value;
      i += 1;
    } else if (arg === "--concurrency") {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value < 1 || value > 10) {
        throw new Error("--concurrency requiere un entero entre 1 y 10");
      }
      concurrency = value;
      i += 1;
    } else if (arg === "--env-file") {
      const value = argv[i + 1];
      if (!value) {
        throw new Error("--env-file requiere una ruta");
      }
      envFile = value;
      i += 1;
    } else {
      throw new Error(`Opción desconocida: ${arg}`);
    }
  }

  if (artistsOnly && albumsOnly) {
    throw new Error("No se pueden combinar --artists-only y --albums-only");
  }

  return {
    dryRun,
    limit,
    concurrency,
    includeArtists: !albumsOnly,
    includeAlbums: !artistsOnly,
    envFile,
    verbose,
  };
}

function loadEnvironment(explicitEnvFile: string | undefined): void {
  if (explicitEnvFile) {
    const resolved = path.resolve(explicitEnvFile);
    if (!existsSync(resolved)) {
      throw new Error(`No existe el archivo de entorno: ${resolved}`);
    }
    loadDotenv({ path: resolved, override: true });
    return;
  }

  const localEnv = path.resolve(".env.local");
  if (existsSync(localEnv)) {
    loadDotenv({ path: localEnv });
  }
  const defaultEnv = path.resolve(".env");
  if (existsSync(defaultEnv)) {
    loadDotenv({ path: defaultEnv });
  }
}

function createPgMigrationDb(pool: Pool): BlobMigrationDb {
  return {
    artist: {
      async findMany(args) {
        const limitClause = args.take !== undefined ? "LIMIT $1" : "";
        const params = args.take !== undefined ? [args.take] : [];
        const { rows } = await pool.query<{
          id: string;
          name: string;
          mbid: string | null;
          bio: string | null;
          deezerId: string | null;
          imagePath: string | null;
        }>(
          `SELECT "id", "name", "mbid", "bio", "deezerId", "imagePath"
           FROM "Artist"
           WHERE "imageLocked" = false
             AND "imagePath" IS NOT NULL
             AND "imagePath" NOT LIKE 'https://%'
             AND "imagePath" NOT LIKE 'http://%'
           ORDER BY "id" ASC
           ${limitClause}`,
          params,
        );
        return rows;
      },
      async updateMany(args) {
        if (args.data.deezerId !== undefined) {
          const result = await pool.query(
            `UPDATE "Artist"
             SET "imagePath" = $1, "deezerId" = $2, "updatedAt" = NOW()
             WHERE "id" = $3 AND "imagePath" = $4 AND "imageLocked" = false`,
            [args.data.imagePath, args.data.deezerId, args.where.id, args.where.imagePath],
          );
          return { count: result.rowCount ?? 0 };
        }
        const result = await pool.query(
          `UPDATE "Artist"
           SET "imagePath" = $1, "updatedAt" = NOW()
           WHERE "id" = $2 AND "imagePath" = $3 AND "imageLocked" = false`,
          [args.data.imagePath, args.where.id, args.where.imagePath],
        );
        return { count: result.rowCount ?? 0 };
      },
    },
    album: {
      async findMany(args) {
        const limitClause = args.take !== undefined ? "LIMIT $1" : "";
        const params = args.take !== undefined ? [args.take] : [];
        const { rows } = await pool.query<{
          id: string;
          title: string;
          mbid: string | null;
          coverPath: string | null;
          artistName: string;
        }>(
          `SELECT a."id", a."title", a."mbid", a."coverPath", ar."name" AS "artistName"
           FROM "Album" a
           INNER JOIN "Artist" ar ON ar."id" = a."artistId"
           WHERE a."coverPath" IS NOT NULL
             AND a."coverPath" NOT LIKE 'https://%'
             AND a."coverPath" NOT LIKE 'http://%'
           ORDER BY a."id" ASC
           ${limitClause}`,
          params,
        );
        return rows.map((row) => ({
          id: row.id,
          title: row.title,
          mbid: row.mbid,
          coverPath: row.coverPath,
          artist: { name: row.artistName },
        }));
      },
      async updateMany(args) {
        const result = await pool.query(
          `UPDATE "Album"
           SET "coverPath" = $1, "updatedAt" = NOW()
           WHERE "id" = $2 AND "coverPath" = $3`,
          [args.data.coverPath, args.where.id, args.where.coverPath],
        );
        return { count: result.rowCount ?? 0 };
      },
    },
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  loadEnvironment(args.envFile);

  const [
    { getDb, normalizePostgresConnectionString },
    { cleanEnvString },
    { isVercelBlobEnabled },
    { migrateLegacyBlobArtwork },
  ] = await Promise.all([
    import("@/server/db"),
    import("@/server/env"),
    import("@/server/media-storage"),
    import("@/server/sync/migrate-blob-artwork"),
  ]);

  if (!args.dryRun && !isVercelBlobEnabled()) {
    console.warn(
      "[KUE] Aviso: BLOB_READ_WRITE_TOKEN / BLOB_STORE_ID no están configurados; se usará MEDIA_DIR local en lugar de Vercel Blob.",
    );
  }

  console.log(
    `[KUE] Iniciando migración de artwork legacy (${args.dryRun ? "DRY-RUN" : "EJECUCIÓN REAL"}, concurrency=${args.concurrency}${args.limit ? `, limit=${args.limit}` : ""})...`,
  );

  const rawDbUrl =
    cleanEnvString(process.env.DATABASE_URL_POOLED) ?? cleanEnvString(process.env.DATABASE_URL);
  const isPostgres = Boolean(rawDbUrl && /^postgres(ql)?:\/\//i.test(rawDbUrl));

  let pgPool: Pool | null = null;
  let prismaDb: ReturnType<typeof getDb> | null = null;
  let db: BlobMigrationDb | ReturnType<typeof getDb>;

  if (isPostgres && rawDbUrl) {
    // Query PostgreSQL directly via pg.Pool so local runs work without regenerating Prisma for PG.
    pgPool = new Pool({
      connectionString: normalizePostgresConnectionString(rawDbUrl),
      max: 5,
      connectionTimeoutMillis: 10_000,
      query_timeout: 20_000,
    });
    db = createPgMigrationDb(pgPool);
  } else {
    prismaDb = getDb();
    db = prismaDb;
  }

  let processed = 0;
  try {
    const result = await migrateLegacyBlobArtwork({
      db,
      dryRun: args.dryRun,
      concurrency: args.concurrency,
      includeArtists: args.includeArtists,
      includeAlbums: args.includeAlbums,
      ...(args.limit !== undefined ? { limit: args.limit } : {}),
      onProgress: (event) => {
        processed += 1;
        if (args.verbose || event.outcome === "error") {
          const detail =
            event.outcome === "error"
              ? `error=${event.error}`
              : event.externalUrl
                ? `${event.legacyPath} -> ${event.externalUrl}`
                : `${event.legacyPath} (sin URL externa, conservado)`;
          console.log(`[${event.entity}:${event.outcome}] ${event.label}: ${detail}`);
        } else if (processed % 25 === 0) {
          console.log(`[KUE] Procesados ${processed} elementos...`);
        }
      },
    });

    console.log("\n=== Resumen de migración ===");
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await pgPool?.end();
    await prismaDb?.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error("[KUE] Error en blob:migrate-artwork:", err instanceof Error ? err.message : err);
  process.exit(1);
});
