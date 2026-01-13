using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Vonk.Core.Pluggability;

namespace EOverdrachtAndOpenEhr;

[VonkConfiguration(order: 1115)]
public static class EOverdrachtPluginConfiguration
{
    public static IServiceCollection ConfigureServices(IServiceCollection services, IConfiguration configuration)
    {
        // Register HTTP clients
        services.AddHttpClient("OpenFhir",
            client =>
            {
                client.BaseAddress = new Uri(configuration["eOverdrachtPlugin:openFhirEndpoint"]);
            });

        services.AddHttpClient("LocalFhir",
            client =>
            {
                client.BaseAddress = new Uri(configuration["eOverdrachtPlugin:localFhirEndpoint"]);
            });

        // Register services
        services.TryAddScoped<OpenFhirHttpClient>();
        services.TryAddScoped<McsdRouting>();

        return services;
    }

    public static IApplicationBuilder Configure(IApplicationBuilder app)
    {
        app.UseMiddleware<TaskInterceptorService>();

        return app;
    }
}