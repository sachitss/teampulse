using System.Text.Json;

namespace TeamPulse.Agent.Core.Contracts;

/// Single JSON configuration used everywhere: PascalCase in C#, snake_case on the wire,
/// UTC ISO-8601 timestamps (the default for DateTimeOffset), nulls omitted.
public static class AgentJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };

    public static string Serialize<T>(T value) => JsonSerializer.Serialize(value, Options);
    public static T? Deserialize<T>(string json) => JsonSerializer.Deserialize<T>(json, Options);
}
