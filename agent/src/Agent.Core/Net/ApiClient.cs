using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using Microsoft.Extensions.Logging;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Secure;

namespace TeamPulse.Agent.Core.Net;

public sealed class DeviceRevokedException : Exception { public DeviceRevokedException() : base("Device revoked by the server.") { } }

/// The stored device_token is no longer valid (e.g. this machine was retired and re-created
/// server-side after a revoke/re-enroll). Unlike a revoke, the fix is to enroll again with a
/// fresh code — not to wipe and go quiet. The host surfaces this and offers re-enrollment.
public sealed class ReenrollRequiredException : Exception { public ReenrollRequiredException() : base("This device must be re-enrolled.") { } }

public sealed class ApiException : Exception
{
    public int Status { get; }
    public string Code { get; }
    public bool Retryable { get; }
    public ApiException(int status, string code, string message, bool retryable) : base($"{status} {code}: {message}")
    { Status = status; Code = code; Retryable = retryable; }
}

/// Talks to /agent/v1. Holds the short-lived access token, refreshes it with the
/// stored device_token, rotates the device_token when the server returns a new one,
/// and turns 401 device_revoked into a typed exception so the host can stop + wipe.
public sealed class ApiClient
{
    private readonly HttpClient _http;
    private readonly SecureStore _store;
    private readonly ILogger _log;
    private readonly string _base;           // e.g. https://teampulse.medtec24.eu/agent/v1
    private SecureStore.State _state;
    private string? _accessToken;
    private DateTimeOffset _accessExpires = DateTimeOffset.MinValue;
    private readonly SemaphoreSlim _refreshLock = new(1, 1);

    public ApiClient(HttpClient http, SecureStore store, SecureStore.State state, ILogger log)
    {
        _http = http; _store = store; _state = state; _log = log;
        _base = state.BaseUrl.TrimEnd('/') + "/agent/v1";
    }

    public static async Task<EnrollResponse> EnrollAsync(HttpClient http, string baseUrl, EnrollRequest req, CancellationToken ct)
    {
        using var res = await http.PostAsync(baseUrl.TrimEnd('/') + "/agent/v1/enroll", JsonContent(req), ct);
        await ThrowIfError(res, ct);
        return (await Read<EnrollResponse>(res, ct))!;
    }

    // ---- token lifecycle ----------------------------------------------------
    private async Task EnsureTokenAsync(CancellationToken ct)
    {
        if (_accessToken != null && DateTimeOffset.UtcNow < _accessExpires - TimeSpan.FromSeconds(60)) return;
        await RefreshAsync(ct);
    }

    public async Task RefreshAsync(CancellationToken ct)
    {
        await _refreshLock.WaitAsync(ct);
        try
        {
            if (_accessToken != null && DateTimeOffset.UtcNow < _accessExpires - TimeSpan.FromSeconds(60)) return;
            using var res = await _http.PostAsync(_base + "/token/refresh", JsonContent(new RefreshRequest(_state.DeviceToken)), ct);
            if (res.StatusCode == HttpStatusCode.Unauthorized)
            {
                if (await CodeIs(res, "device_revoked", ct)) throw new DeviceRevokedException();
                if (await CodeIs(res, "device_token_invalid", ct)) throw new ReenrollRequiredException();
            }
            await ThrowIfError(res, ct);
            var r = (await Read<RefreshResponse>(res, ct))!;
            _accessToken = r.AccessToken;
            _accessExpires = r.AccessTokenExpiresAt;
            if (!string.IsNullOrEmpty(r.DeviceToken) && r.DeviceToken != _state.DeviceToken)
            {
                _state = _state with { DeviceToken = r.DeviceToken };
                _store.Save(_state);   // rotate atomically
            }
        }
        finally { _refreshLock.Release(); }
    }

    private async Task<HttpResponseMessage> SendAuthed(Func<HttpRequestMessage> make, CancellationToken ct, bool retried = false)
    {
        await EnsureTokenAsync(ct);
        var req = make();
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _accessToken);
        var res = await _http.SendAsync(req, ct);
        if (res.StatusCode == HttpStatusCode.Unauthorized)
        {
            if (await CodeIs(res, "device_revoked", ct)) throw new DeviceRevokedException();
            if (!retried) { res.Dispose(); _accessToken = null; await RefreshAsync(ct); return await SendAuthed(make, ct, retried: true); }
        }
        return res;
    }

    // ---- endpoints ----------------------------------------------------------
    public async Task<PolicyDoc> GetPolicyAsync(CancellationToken ct)
    {
        using var res = await SendAuthed(() => new HttpRequestMessage(HttpMethod.Get, _base + "/policy"), ct);
        await ThrowIfError(res, ct);
        return (await Read<PolicyDoc>(res, ct))!;
    }

    public async Task PostSessionAsync(SessionEvent ev, CancellationToken ct)
    {
        using var res = await SendAuthed(() => Idem(new HttpRequestMessage(HttpMethod.Post, _base + "/sessions") { Content = JsonContent(ev) }), ct);
        await ThrowIfError(res, ct);
    }

    public async Task<HeartbeatResponse> HeartbeatAsync(Heartbeat hb, CancellationToken ct)
    {
        using var res = await SendAuthed(() => new HttpRequestMessage(HttpMethod.Post, _base + "/heartbeat") { Content = JsonContent(hb) }, ct);
        await ThrowIfError(res, ct);
        return (await Read<HeartbeatResponse>(res, ct)) ?? new HeartbeatResponse();
    }

    public async Task<EventsResponse> PostEventsAsync(EventBatch batch, CancellationToken ct)
    {
        using var res = await SendAuthed(() => Idem(new HttpRequestMessage(HttpMethod.Post, _base + "/events") { Content = JsonContent(batch) }, batch.BatchId), ct);
        await ThrowIfError(res, ct);
        return (await Read<EventsResponse>(res, ct)) ?? new EventsResponse();
    }

    public async Task<ScreenshotRegisterResponse> RegisterScreenshotAsync(ScreenshotRegister reg, CancellationToken ct)
    {
        using var res = await SendAuthed(() => Idem(new HttpRequestMessage(HttpMethod.Post, _base + "/screenshots") { Content = JsonContent(reg) }, reg.ScreenshotId), ct);
        await ThrowIfError(res, ct);
        return (await Read<ScreenshotRegisterResponse>(res, ct))!;
    }

    public async Task UploadScreenshotBytesAsync(string uploadUrl, byte[] jpeg, CancellationToken ct)
    {
        var content = new ByteArrayContent(jpeg);
        content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        using var res = await _http.PutAsync(uploadUrl, content, ct);   // absolute URL, token in query — no Bearer
        await ThrowIfError(res, ct);
    }

    public async Task ConfirmScreenshotAsync(string screenshotId, ScreenshotConfirm confirm, CancellationToken ct)
    {
        using var res = await SendAuthed(() => new HttpRequestMessage(HttpMethod.Post, _base + $"/screenshots/{screenshotId}/confirm") { Content = JsonContent(confirm) }, ct);
        await ThrowIfError(res, ct);
    }

    public async Task PostDiagnosticsAsync(Diagnostics d, CancellationToken ct)
    {
        using var res = await SendAuthed(() => new HttpRequestMessage(HttpMethod.Post, _base + "/diagnostics") { Content = JsonContent(d) }, ct);
        await ThrowIfError(res, ct);
    }

    // ---- helpers ------------------------------------------------------------
    private static HttpRequestMessage Idem(HttpRequestMessage req, string? key = null)
    {
        req.Headers.TryAddWithoutValidation("Idempotency-Key", key ?? Guid.NewGuid().ToString());
        return req;
    }
    private static StringContent JsonContent<T>(T value) =>
        new(AgentJson.Serialize(value), Encoding.UTF8, "application/json");
    private static async Task<T?> Read<T>(HttpResponseMessage res, CancellationToken ct) =>
        AgentJson.Deserialize<T>(await res.Content.ReadAsStringAsync(ct));

    private static async Task<bool> CodeIs(HttpResponseMessage res, string code, CancellationToken ct)
    {
        try { var e = AgentJson.Deserialize<ApiError>(await res.Content.ReadAsStringAsync(ct)); return e?.Error?.Code == code; }
        catch { return false; }
    }

    private static async Task ThrowIfError(HttpResponseMessage res, CancellationToken ct)
    {
        if (res.IsSuccessStatusCode) return;
        string code = "server_error", message = res.ReasonPhrase ?? "error"; bool retryable = (int)res.StatusCode >= 500;
        try
        {
            var e = AgentJson.Deserialize<ApiError>(await res.Content.ReadAsStringAsync(ct));
            if (e?.Error != null) { code = e.Error.Code; message = e.Error.Message; retryable = e.Error.Retryable; }
        }
        catch { /* non-JSON error body */ }
        throw new ApiException((int)res.StatusCode, code, message, retryable);
    }
}
