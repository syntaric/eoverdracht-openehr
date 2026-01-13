# eOverdracht Firely Server Plugin

This is a Firely Server (formerly Vonk) plugin that implements eOverdracht and OpenEHR integration logic. It intercepts POST requests to `/Task/{id}` with empty bodies and processes eOverdracht notifications.

## Overview

The plugin handles the following workflow:

1. Intercepts POST requests to `/Task/{id}` with empty body (eOverdracht notification)
2. Uses mCSD (Mobile Care Services Discovery) to find the appropriate FHIR endpoint for the organization
3. Fetches the workflow Task from the remote FHIR endpoint
4. Extracts patient information and finds the corresponding EHR ID
5. Locates the OpenEHR endpoint for the organization
6. Fetches the nursing handoff composition from the OpenEHR CDR
7. Converts the OpenEHR composition to a FHIR Bundle using OpenFHIR
8. Posts the FHIR Bundle to the local FHIR server

## Components

### TaskInterceptorService
ASP.NET middleware that intercepts incoming HTTP requests to the FHIR server. Hooks into Vonk's request processing pipeline.

### McsdRouting
Implements Mobile Care Services Discovery (mCSD) routing logic to find endpoints based on Organization identifiers and payload types. Uses Vonk's `ISearchRepository` for FHIR resource queries.

### OpenFhirHttpClient
HTTP client for communicating with the OpenFHIR service to convert between OpenEHR compositions and FHIR Bundles.

### EoverdrachtPluginConfiguration
Plugin configuration class that registers services and middleware with Vonk's dependency injection container.

## Configuration

Configure the plugin in your Firely Server `appsettings.json`:

```json
{
  "eOverdrachtPlugin": {
    "openFhirEndpoint": "http://receiver-openfhir:8080",
    "localFhirEndpoint": "http://receiver-fhir:4080",
    "openEhrEndpoint": "http://sender-cdr:8080/ehrbase",
    "eOverdrachtFhirPathCriteria": "Task.code.coding.where(system='http://fhir.nl/fhir/NamingSystem/TaskCode').code='pull-notification'"
  },
  "PipelineOptions": {
    "PluginDirectory": "./plugins",
    "Branches": [
      {
        "Path": "/",
        "Include": [
          "Vonk.Core",
          "Vonk.Fhir.R4",
          "Vonk.Repository.MongoDb.MongoDbVonkConfiguration",
          "EOverdrachtAndOpenEhr"
        ]
      }
    ]
  }
}
```

## Building

Build the plugin using the .NET CLI:

```bash
cd firely/eoverdracht-plugin
dotnet build
```

Or build the entire solution:

```bash
cd firely
dotnet build EOverdrachtPlugin.sln
```

This will create the plugin assembly in `eoverdracht-plugin/bin/Debug/net6.0/` or `eoverdracht-plugin/bin/Release/net6.0/`.

## Installation

### Deployment to Firely Server

1. Build the plugin in Release mode:
   ```bash
   dotnet build -c Release
   ```

2. Copy the built DLL to your Firely Server's plugins directory:
   ```bash
   cp eoverdracht-plugin/bin/Release/net6.0/EOverdrachtPlugin.dll /path/to/firely/plugins/
   ```

3. Ensure your `appsettings.json` includes the plugin in the pipeline configuration (see Configuration section above)

4. Restart Firely Server

### Docker Integration

The plugin is already configured for Docker deployment. The docker-compose configuration mounts the plugins directory:

```yaml
sender-fhir:
  image: firely/server:latest
  volumes:
    - ./firely/plugins/:/app/plugins/
    - ./firely/sender-config/appsettings.json:/app/appsettings.json
```

To deploy:

1. Build the plugin
2. Copy the DLL to `firely/plugins/` directory
3. Start the Docker containers:
   ```bash
   docker-compose up
   ```

## Requirements

- .NET 6.0 or higher
- Firely Server (Vonk) compatible version
- Valid Firely Server license
- Access to OpenFHIR service for conversion
- Access to OpenEHR CDR
- MongoDB for FHIR resource storage

## Configuration Details

### Sender Configuration

For the sender FHIR server (`firely/sender-config/appsettings.json`):

```json
{
  "eOverdrachtPlugin": {
    "openFhirEndpoint": "http://localhost:8080",
    "openEhrEndpoint": "http://localhost:8081/ehrbase",
    "eOverdrachtFhirPathCriteria": "Task.code.coding.where(system='http://fhir.nl/fhir/NamingSystem/TaskCode').code='pull-notification'"
  }
}
```

### Receiver Configuration

For the receiver FHIR server (`firely/receiver-config/appsettings.json`):

```json
{
  "eOverdrachtPlugin": {
    "openFhirEndpoint": "http://receiver-openfhir:8080",
    "localFhirEndpoint": "http://receiver-fhir:4080"
  }
}
```

## Known Limitations

1. **Organization Identifier**: Currently uses a hardcoded organization identifier. This should be determined from request context or configuration.
2. **Error Handling**: Some error scenarios may need additional handling depending on your deployment
3. **Authentication**: Does not handle authentication for remote endpoints. Add authentication as needed.
4. **License Required**: Firely Server requires a valid commercial license to run.

## Testing

To test the plugin:

1. Ensure all required services are running (Firely Server, OpenFHIR, OpenEHR CDR)
2. Create an Organization with Endpoints in the FHIR server
3. Create a Patient with an `ehrid` identifier
4. Send a POST request to `/Task/{taskId}` with an empty body

```bash
curl -X POST http://localhost:8080/Task/example-task-id \
  -H "Content-Type: application/fhir+json"
```

The plugin should:
- Fetch the workflow Task from the remote endpoint
- Find the EHR ID for the patient
- Fetch the composition from OpenEHR
- Convert it to FHIR and post to the local server

## Troubleshooting

### Enable Debug Logging

Add logging configuration to your `logsettings.json`:

```json
{
  "Serilog": {
    "MinimumLevel": {
      "Default": "Information",
      "Override": {
        "EOverdrachtAndOpenEhr": "Debug"
      }
    }
  }
}
```

### Common Issues

1. **Plugin Not Loading**: Check that the plugin DLL is in the correct plugins directory and that the plugin name is included in the PipelineOptions configuration.

2. **Configuration Not Found**: Ensure the `eOverdrachtPlugin` section exists in your `appsettings.json` with all required endpoints.

3. **License Errors**: Verify that your Firely Server license file is correctly mounted and valid.

4. **MongoDB Connection Issues**: Check MongoDB connection string in `appsettings.json` and ensure MongoDB is running.

## Architecture

### Request Flow

```
1. Client sends POST /Task/{id} with empty body
2. TaskInterceptorService intercepts the request
3. Plugin extracts Task ID from URL path
4. McsdRouting finds Organization and Endpoint via mCSD
5. Plugin fetches workflow Task from remote endpoint
6. Plugin finds Patient and extracts EHR ID
7. Plugin fetches composition from OpenEHR CDR
8. OpenFhirHttpClient converts composition to FHIR Bundle
9. Plugin posts Bundle to local FHIR server
10. Returns OperationOutcome to client
```

### Vonk Integration Points

- **Middleware**: Uses ASP.NET Core middleware pattern via `IApplicationBuilder`
- **Repository**: Uses Vonk's `ISearchRepository` for FHIR resource queries
- **Context**: Uses `IVonkContext` for request context and server base URL
- **Configuration**: Registered via `[VonkConfiguration]` attribute

## Development

### Project Structure

```
firely/
├── EOverdrachtPlugin.sln
├── eoverdracht-plugin/
│   ├── EOverdrachtPlugin.csproj
│   ├── TaskInterceptorService.cs
│   ├── McsdRouting.cs
│   ├── OpenFhirHttpClient.cs
│   └── EoverdrachtPluginConfiguration.cs
├── sender-config/
│   ├── appsettings.json
│   └── logsettings.json
├── receiver-config/
│   ├── appsettings.json
│   └── logsettings.json
└── plugins/
    └── (compiled plugin DLLs go here)
```

### Adding New Features

1. Add your service class to the `EOverdrachtAndOpenEhr` namespace
2. Register services in `EoverdrachtPluginConfiguration.ConfigureServices()`
3. Add middleware in `EoverdrachtPluginConfiguration.Configure()` if needed
4. Rebuild and redeploy the plugin

## License

See the LICENSE file in the root directory. This plugin is licensed for non-commercial use only.
