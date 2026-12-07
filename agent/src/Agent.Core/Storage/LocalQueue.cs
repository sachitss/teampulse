using System.Security.Cryptography;
using Microsoft.Data.Sqlite;
using TeamPulse.Agent.Core.Contracts;

namespace TeamPulse.Agent.Core.Storage;

/// Encrypted local outbox (prompt B, module 7 / contract §9). Every captured item is
/// persisted here, encrypted at rest with DPAPI (machine scope), BEFORE any upload is
/// attempted. Items leave only after the server confirms them (202 accept / 409 dup),
/// or when told to drop a malformed one. On device_revoked the whole file is wiped.
///
/// The SQLite file sits in %ProgramData%\TeamPulse (a machine-protected folder) and the
/// payload BLOBs are DPAPI-encrypted, so a lifted .db reveals nothing. (SQLCipher can be
/// swapped in for whole-file encryption as later hardening — see README.)
public sealed class LocalQueue : IDisposable
{
    private readonly SqliteConnection _db;
    private readonly object _lock = new();
    private static readonly byte[] Entropy = System.Text.Encoding.UTF8.GetBytes("TeamPulse.Agent.Queue.v1");

    public LocalQueue(string? dir = null)
    {
        dir ??= Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "TeamPulse");
        Directory.CreateDirectory(dir);
        _db = new SqliteConnection($"Data Source={Path.Combine(dir, "queue.db")}");
        _db.Open();
        Exec("""
            pragma journal_mode=wal;
            create table if not exists events   (event_id text primary key, payload blob not null, created_at integer not null);
            create table if not exists sessions (seq integer primary key autoincrement, payload blob not null, created_at integer not null);
            create table if not exists shots     (screenshot_id text primary key, meta blob not null, jpeg blob not null,
                                                   state text not null, upload_url text, created_at integer not null);
        """);
    }

    private static byte[] Enc(byte[] plain) => ProtectedData.Protect(plain, Entropy, DataProtectionScope.LocalMachine);
    private static byte[] Dec(byte[] blob) => ProtectedData.Unprotect(blob, Entropy, DataProtectionScope.LocalMachine);
    private static byte[] EncJson<T>(T v) => Enc(System.Text.Encoding.UTF8.GetBytes(AgentJson.Serialize(v)));
    private static T DecJson<T>(byte[] blob) => AgentJson.Deserialize<T>(System.Text.Encoding.UTF8.GetString(Dec(blob)))!;
    private static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    // ---- events -------------------------------------------------------------
    public void AddEvent(ActivityEvent e)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "insert or ignore into events (event_id, payload, created_at) values ($id, $p, $t)";
            c.Parameters.AddWithValue("$id", e.EventId);
            c.Parameters.AddWithValue("$p", EncJson(e));
            c.Parameters.AddWithValue("$t", Now);
            c.ExecuteNonQuery();
        }
    }

    public List<ActivityEvent> TakeEvents(int limit)
    {
        lock (_lock)
        {
            var list = new List<ActivityEvent>();
            using var c = _db.CreateCommand();
            c.CommandText = "select payload from events order by created_at limit $n";
            c.Parameters.AddWithValue("$n", limit);
            using var r = c.ExecuteReader();
            while (r.Read()) { try { list.Add(DecJson<ActivityEvent>((byte[])r[0])); } catch { } }
            return list;
        }
    }

    public void RemoveEvents(IEnumerable<string> ids)
    {
        lock (_lock)
        {
            using var tx = _db.BeginTransaction();
            foreach (var id in ids)
            {
                using var c = _db.CreateCommand();
                c.Transaction = tx;
                c.CommandText = "delete from events where event_id = $id";
                c.Parameters.AddWithValue("$id", id);
                c.ExecuteNonQuery();
            }
            tx.Commit();
        }
    }

    // ---- sessions (ordered) -------------------------------------------------
    public void AddSession(SessionEvent e)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "insert into sessions (payload, created_at) values ($p, $t)";
            c.Parameters.AddWithValue("$p", EncJson(e));
            c.Parameters.AddWithValue("$t", Now);
            c.ExecuteNonQuery();
        }
    }

    public List<(long Seq, SessionEvent Ev)> TakeSessions(int limit)
    {
        lock (_lock)
        {
            var list = new List<(long, SessionEvent)>();
            using var c = _db.CreateCommand();
            c.CommandText = "select seq, payload from sessions order by seq limit $n";
            c.Parameters.AddWithValue("$n", limit);
            using var r = c.ExecuteReader();
            while (r.Read()) { try { list.Add((r.GetInt64(0), DecJson<SessionEvent>((byte[])r[1]))); } catch { } }
            return list;
        }
    }

    public void RemoveSession(long seq)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "delete from sessions where seq = $s";
            c.Parameters.AddWithValue("$s", seq);
            c.ExecuteNonQuery();
        }
    }

    // ---- screenshots --------------------------------------------------------
    public void AddScreenshot(string id, ScreenshotRegister meta, byte[] jpeg)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "insert or ignore into shots (screenshot_id, meta, jpeg, state, created_at) values ($id, $m, $j, 'new', $t)";
            c.Parameters.AddWithValue("$id", id);
            c.Parameters.AddWithValue("$m", EncJson(meta));
            c.Parameters.AddWithValue("$j", Enc(jpeg));
            c.Parameters.AddWithValue("$t", Now);
            c.ExecuteNonQuery();
        }
    }

    public List<(string Id, ScreenshotRegister Meta, byte[] Jpeg, string State, string? UploadUrl)> TakeShots(int limit)
    {
        lock (_lock)
        {
            var list = new List<(string, ScreenshotRegister, byte[], string, string?)>();
            using var c = _db.CreateCommand();
            c.CommandText = "select screenshot_id, meta, jpeg, state, upload_url from shots order by created_at limit $n";
            c.Parameters.AddWithValue("$n", limit);
            using var r = c.ExecuteReader();
            while (r.Read())
            {
                try { list.Add((r.GetString(0), DecJson<ScreenshotRegister>((byte[])r[1]), Dec((byte[])r[2]), r.GetString(3), r.IsDBNull(4) ? null : r.GetString(4))); }
                catch { }
            }
            return list;
        }
    }

    public void SetShotState(string id, string state, string? uploadUrl = null)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "update shots set state = $s, upload_url = coalesce($u, upload_url) where screenshot_id = $id";
            c.Parameters.AddWithValue("$id", id);
            c.Parameters.AddWithValue("$s", state);
            c.Parameters.AddWithValue("$u", (object?)uploadUrl ?? DBNull.Value);
            c.ExecuteNonQuery();
        }
    }

    public void RemoveShot(string id)
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "delete from shots where screenshot_id = $id";
            c.Parameters.AddWithValue("$id", id);
            c.ExecuteNonQuery();
        }
    }

    public int Depth()
    {
        lock (_lock)
        {
            using var c = _db.CreateCommand();
            c.CommandText = "select (select count(*) from events) + (select count(*) from sessions) + (select count(*) from shots)";
            return Convert.ToInt32(c.ExecuteScalar());
        }
    }

    public void WipeAll()
    {
        lock (_lock) { Exec("delete from events; delete from sessions; delete from shots;"); }
    }

    private void Exec(string sql)
    {
        using var c = _db.CreateCommand();
        c.CommandText = sql;
        c.ExecuteNonQuery();
    }

    public void Dispose() => _db.Dispose();
}
