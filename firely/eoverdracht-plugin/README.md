# eOverdracht OpenEHR Plugin for Firely Server

This is a Firely Server plugin that integrates OpenEHR with FHIR, enabling seamless data exchange between OpenEHR compositions and FHIR resources.

## Overview

This plugin acts as a facade/interceptor for Firely Server, automatically converting FHIR resources to OpenEHR compositions when they are created in the FHIR server.

## Components

### Core Files

- **EOverdrachtPlugin.csproj** - Project file with dependencies on Vonk (Firely Server) packages
- **FirelyFacadeAndOpenEHRPluginConfiguration.cs** - Plugin configuration and dependency injection setup
- **OpenEHRIntegrator.cs** - Main integration logic implementing IResourceChangeRepository and ISearchRepository
- **OpenEhrHttpClient.cs** - HTTP client for communicating with EHRbase
- **OpenFhirHttpClient.cs** - HTTP client for FHIR-to-OpenEHR conversion
- **OpenEhrPluginConfig.cs** - Configuration model for plugin settings

## How It Works

### General Resource Processing

1. When a FHIR resource is created in Firely Server, the `OpenEHRIntegrator.Create()` method is invoked
2. The plugin converts the FHIR resource to an OpenEHR composition using `OpenFhirHttpClient`
3. The OpenEHR composition is stored in EHRbase using `OpenEhrHttpClient`
4. The original FHIR resource continues through the normal Firely Server pipeline

### eOverdracht Task Notification

The plugin intercepts POST requests to `/Task/{id}` with an empty body:

1. **POST /Task/{workflowTaskId}** with empty body → eOverdracht notification
2. Plugin uses mCSD (Mobile Care Services Discovery) to find the endpoint for the organization
3. Fetches the workflow Task from the discovered endpoint using the Task ID from the URL
4. Returns the fetched Task as the response

**Normal Task processing:**
- POST /Task/{id} **with payload** → continues with normal Task creation
- POST /Task **without ID** → continues with normal Task creation

## Configuration

The plugin expects the following configuration in `appsettings.json`:

```json
{
  "eOverdrachtPlugin": {
    "openFhirEndpoint": "http://localhost:8080",
    "openEhrEndpoint": "http://localhost:8081/ehrbase",
    "localFhirEndpoint": "http://localhost:8080"
  }
}
```

### Configuration Options

- **openFhirEndpoint**: Endpoint for the FHIR-to-OpenEHR conversion service
- **openEhrEndpoint**: Endpoint for the EHRbase OpenEHR server
- **localFhirEndpoint**: Endpoint for the local FHIR server where converted bundles are posted

## Building

This is a .NET 8.0 class library. To build:

```bash
dotnet build
```

## Installation

1. Build the plugin
2. Copy the built DLL to the Firely Server plugins directory
3. Configure the endpoints in `appsettings.json`
4. Restart Firely Server

## Dependencies

- .NET 8.0
- Vonk.Core 5.7.0
- Vonk.Fhir.R4 5.7.0
- Hl7.Fhir.Specification.R4 5.7.0

## Notes

- Currently only implements the `Create` method - Update and Delete are not implemented
- Only non-AuditEvent resources are converted to OpenEHR
- Uses a hardcoded EHR ID: `ceb52df1-bdd4-4614-8ab5-063aea4f0b8f`
- **eOverdracht workflow:** Organization identifier is currently hardcoded - needs to be determined from request context
