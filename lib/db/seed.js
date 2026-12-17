const { Client } = require('pg');
const bcrypt = require('bcryptjs');

// Jalankan: DATABASE_URL=... SEED_PASSWORD=... node lib/db/seed.js
const conString = process.env.DATABASE_URL;
const seedPassword = process.env.SEED_PASSWORD;
if (!conString || !seedPassword || seedPassword.length < 8) {
    console.error('Set DATABASE_URL dan SEED_PASSWORD (minimal 8 karakter) sebelum menjalankan seed.');
    process.exit(1);
}

async function run() {
    const client = new Client({ connectionString: conString });
    await client.connect();

    const hash = await bcrypt.hash(seedPassword, 12);

    const users = [
        { u: 'admin', f: 'Administrator', r: 'ADMIN' },
        { u: 'gudang1', f: 'Petugas Gudang', r: 'GUDANG' },
        { u: 'cabang1', f: 'Petugas Cabang', r: 'CABANG' },
        { u: 'spi', f: 'Auditor SPI', r: 'SPI' }
    ];

    for (const user of users) {
        console.log(`Upserting ${user.u}...`);
        await client.query(`
      INSERT INTO users (username, full_name, role, password_hash, is_active, status) 
      VALUES ($1, $2, $3, $4, true, 'active')
      ON CONFLICT (username) DO NOTHING
    `, [user.u, user.f, user.r, hash]);
    }

    // Verify
    const res = await client.query('SELECT id, username, role, substring(password_hash, 1, 20) as hash_prefix FROM users');
    console.log('Users in DB:', res.rows);

    // Quick verify the hash works
    const ok = await bcrypt.compare(seedPassword, hash);
    console.log('Hash verification (password vs hash):', ok);

    console.log('Seed completed!');
    await client.end();
    process.exit(0);
}

run().catch(console.error);
