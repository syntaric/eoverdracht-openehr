using System.Text.Json;
using Vonk.Core.Common;

namespace EOverdrachtAndOpenEhr;

public class OpenFhirHttpClient
{

    private readonly HttpClient _httpClient;

    public OpenFhirHttpClient(IHttpClientFactory factory)
    {
        _httpClient = factory.CreateClient("OpenFhir");
    }
    
    
    public async Task<string> toOpenEhr(IResource input)
    {
        var httpResponseMessage = await _httpClient.PostAsync("openfhir/toopenehr",
            new StringContent(JsonSerializer.Serialize(input)));
        var jsonResponse = await httpResponseMessage.Content.ReadAsStringAsync();
        // this is openehr composition
        return jsonResponse;
    }

    public async Task<string> toFhir(string openEhrComposition)
    {
        var content = new StringContent(openEhrComposition, System.Text.Encoding.UTF8, "application/json");
        var httpResponseMessage = await _httpClient.PostAsync("openfhir/tofhir", content);
        httpResponseMessage.EnsureSuccessStatusCode();
        var jsonResponse = await httpResponseMessage.Content.ReadAsStringAsync();
        // this is FHIR Bundle
        return jsonResponse;
    }
}