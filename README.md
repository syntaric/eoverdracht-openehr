# eOverdracht OpenEHR Integration

A comprehensive integration solution for eOverdracht (electronic patient handoff) workflows with OpenEHR clinical data repositories and FHIR servers. This project demonstrates how to bridge the gap between FHIR-based eOverdracht notifications and OpenEHR-stored clinical data.

## Overview

This project implements a complete eOverdracht workflow that:

1. Receives eOverdracht notification via POST to `/Task/{id}` (empty body)
2. Uses Mobile Care Services Discovery (mCSD) to locate organization endpoints
3. Fetches workflow Task resources from remote FHIR servers
4. Retrieves patient clinical data from OpenEHR CDR (Clinical Data Repository)
5. Converts OpenEHR compositions to FHIR Bundles via OpenFHIR
6. Stores the converted FHIR resources in the local FHIR server

## Architecture

The system consists of two main parts: **Sender** and **Receiver**, each with their own set of services.

### Component Architecture

![Architecture Diagram](architecture.drawio.png)

**Sender Side:**
- **Demo EHR App**: React-based user interface for creating and managing patient data
- **OpenEHR (EHRbase)**: Clinical Data Repository storing patient compositions
- **FHIR Server**: Stores workflow Tasks, Patients, Organizations, and Endpoints
- **Knooppunt** (optional): Nuts Foundation mCSD directory for endpoint discovery

**Receiver Side:**
- **FHIR Server** (Firely/HAPI): Receives notifications and stores converted data
  - **eOverdracht Plugin/Interceptor**: Intercepts Task notifications and orchestrates the workflow
- **OpenFHIR**: Converts OpenEHR compositions to FHIR Bundles

### Workflow Process

![Workflow Swimlane](swimline.drawio.png)

The complete eOverdracht workflow follows these steps:

**Preparation Phase (Sender):**
1. User prepares and queries compositions from OpenEHR CDR
2. User creates a Workflow Task in FHIR server
3. System performs mCSD routing to find recipient endpoint
4. User creates a Notification Task and sends it to recipient

**Processing Phase (Receiver):**
1. **Receive Notification**: Plugin/Interceptor receives POST to `/Task/{id}` (empty body)
2. **Find eOverdracht Server**: Uses mCSD to discover sender's FHIR endpoint
3. **Fetch Workflow Task**: Retrieves the workflow Task from sender's FHIR server
4. **Fetch Referenced Composition**: Gets the OpenEHR composition reference from Task
5. **Retrieve Composition**: Fetches the actual composition from sender's OpenEHR CDR
6. **Transform**: OpenFHIR converts OpenEHR composition to FHIR Bundle
7. **Store**: Saves the FHIR Bundle to receiver's local FHIR server

## Project Structure

```
.
├── demo-ehr/              # Demo React-based EHR frontend
├── firely/                # Firely Server plugin implementation
│   ├── eoverdracht-plugin/    # C# plugin source code
│   ├── sender-config/         # Sender FHIR server configuration
│   ├── receiver-config/       # Receiver FHIR server configuration
│   └── README.md             # Firely plugin documentation
├── hapi/                  # HAPI FHIR interceptor implementation
│   ├── src/main/java/     # Java interceptor source code
│   ├── pom.xml            # Maven build configuration
│   └── README.md          # HAPI interceptor documentation
├── knooppunt/             # Nuts Knooppunt (mCSD) configuration
├── openfhir/              # OpenFHIR templates and configurations
├── docker-compose.yml     # Main docker compose (Firely-based)
├── docker-compose.hapi.yml # Alternative docker compose (HAPI-based)
└── LICENSE                # CC BY-NC 4.0 License

```

## Components

### FHIR Server Implementations

This project provides **two** interchangeable FHIR server implementations:

#### 1. Firely Server (Commercial)
- **Location**: `firely/` directory
- **Plugin**: C# ASP.NET Core middleware
- **Database**: MongoDB
- **License**: Requires Firely Server commercial license
- **Docker Compose**: `docker-compose.yml`
- See [firely/README.md](firely/README.md) for details

#### 2. HAPI FHIR (Open Source)
- **Location**: `hapi/` directory
- **Interceptor**: Java Spring Boot interceptor
- **Database**: PostgreSQL
- **License**: Open source (Apache 2.0)
- **Docker Compose**: `docker-compose.hapi.yml`
- **Status**: ⚠️ **Not yet tested** - requires custom Docker image build and integration
- See [hapi/README.md](hapi/README.md) for details

**Note**: The primary tested implementation uses Firely Server with the C# plugin. The HAPI FHIR interceptor is provided as an alternative implementation but requires additional setup (building custom Docker image, integration testing) before use.

### Supporting Services

- **EHRbase**: OpenEHR CDR for storing clinical data
- **OpenFHIR**: Conversion service between OpenEHR and FHIR formats
- **Nuts Knooppunt**: mCSD (Mobile Care Services Discovery) for endpoint discovery
- **MongoDB**: Database for OpenFHIR and Firely Server
- **PostgreSQL**: Database for EHRbase and HAPI FHIR
- **Demo EHR**: React-based frontend for testing and demonstration

## Quick Start

### Prerequisites

- Docker and Docker Compose
- (For Firely) Valid Firely Server license file at `.secret/firely-license.json`
- (For OpenFHIR) Choose one of:
  - **Self-hosted**: Valid OpenFHIR license file at `.secret/openfhir-license.json`
    - Request a license at: https://open-fhir.com/#access
  - **Sandbox**: Use the public OpenFHIR sandbox
    - Endpoint: https://sandbox.open-fhir.com/atlas
    - Update configuration files (see Configuration section below)

### Option 1: Run with Firely Server

```bash
# Start all services with Firely Server
docker-compose up

# Access points:
# - Sender FHIR Server: http://localhost:8080
# - Sender EHRbase: http://localhost:8081
# - Receiver FHIR Server: http://localhost:8082
# - Receiver OpenFHIR: http://localhost:8083
# - Demo EHR: http://localhost:3000
# - Sender Knooppunt: http://localhost:9084
# - Receiver Knooppunt: http://localhost:9086
```

### Option 2: Run with HAPI FHIR Server

```bash
# Start all services with HAPI FHIR
docker-compose -f docker-compose.hapi.yml up

# Access points (note the /fhir path for HAPI):
# - Sender FHIR Server: http://localhost:8080/fhir
# - Sender EHRbase: http://localhost:8081
# - Receiver FHIR Server: http://localhost:8082/fhir
# - Receiver OpenFHIR: http://localhost:8083
# - Demo EHR: http://localhost:3000
# - Sender Knooppunt: http://localhost:9084
# - Receiver Knooppunt: http://localhost:9086
```

## Detailed Workflow Steps

### Sender Preparation (via Demo EHR)

1. **Create ACP Data**: User creates Advance Care Planning (ACP) compositions in OpenEHR
2. **Query Compositions**: Demo EHR queries available compositions to send
3. **Create Workflow Task**: User creates a workflow Task in sender FHIR server with references to:
   - Patient (with EHR ID)
   - OpenEHR Composition (nursing handoff)
   - Recipient organization
4. **Find Notification Endpoint**: System uses mCSD routing to find recipient's FHIR endpoint
5. **Notify Recipient**: Sends POST to recipient's `/Task/{workflow-task-id}` with **empty body**

### Receiver Processing (Automated by Plugin/Interceptor)

1. **Intercept Notification**: eOverdracht plugin/interceptor catches the POST request
2. **Extract Task ID**: Extracts the workflow Task ID from the URL path
3. **mCSD Lookup**: Queries local FHIR server to find sender's organization and endpoints using mCSD
4. **Fetch Workflow Task**: Retrieves the complete workflow Task from sender's FHIR endpoint
5. **Extract Patient & EHR ID**: Gets patient reference and finds EHR ID from patient identifiers
6. **Locate OpenEHR Endpoint**: Finds sender's OpenEHR endpoint via mCSD (connection type: openehr)
7. **Fetch Composition**: Retrieves the referenced composition from sender's OpenEHR CDR
8. **Convert to FHIR**: Calls OpenFHIR service to convert OpenEHR composition → FHIR Bundle
9. **Post to Local FHIR**: Stores the transaction Bundle in receiver's FHIR server
10. **Return Success**: Sends OperationOutcome response to sender

### Testing the Workflow

```bash
# 1. Create test data (Organization, Endpoints, Patient) in sender FHIR server

# 2. Create a nursing handoff composition in sender EHRbase

# 3. Create a workflow Task referencing the composition

# 4. Send eOverdracht notification
curl -X POST http://localhost:8082/Task/example-task-id \
  -H "Content-Type: application/fhir+json"

# 5. Check receiver FHIR server for imported resources
curl http://localhost:8082/Patient?identifier=...
```

See the individual README files in `firely/` and `hapi/` for detailed testing instructions.

## Development

### Building the Firely Plugin

```bash
cd firely/eoverdracht-plugin
dotnet build
dotnet publish -c Release
cp bin/Release/net6.0/publish/*.dll ../plugins/
```

### Building the HAPI Interceptor

```bash
cd hapi
mvn clean package
# The JAR will be in target/eoverdracht-hapi-interceptor-1.0.0.jar
```

### Building the Demo EHR

```bash
cd demo-ehr
npm install
npm start
```

## Configuration

### OpenFHIR Endpoint Configuration

The OpenFHIR endpoint can be configured to use either a self-hosted instance or the public sandbox.

#### Option A: Self-Hosted OpenFHIR (Default)

Uses the local OpenFHIR container. No changes needed - this is the default configuration.

#### Option B: OpenFHIR Sandbox

To use the public sandbox at https://sandbox.open-fhir.com/atlas, update the following files:

**For Firely Server:**
- `firely/receiver-config/appsettings.json`:
  ```json
  {
    "eOverdrachtPlugin": {
      "openFhirEndpoint": "https://sandbox.open-fhir.com/atlas"
    }
  }
  ```

**For HAPI FHIR:**
- `hapi/src/main/resources/application.yml`:
  ```yaml
  eoverdracht:
    openFhirEndpoint: https://sandbox.open-fhir.com/atlas
  ```

**Docker Compose:**
- Comment out or remove the `receiver-openfhir` service in your docker-compose file
- The receiver FHIR server will use the external sandbox endpoint

### Firely Server Configuration

Configuration files are in `firely/sender-config/` and `firely/receiver-config/`:

- `appsettings.json`: Main configuration including plugin settings
  - `eOverdrachtPlugin.openFhirEndpoint`: OpenFHIR conversion service endpoint
  - `eOverdrachtPlugin.localFhirEndpoint`: Local FHIR server endpoint (receiver only)
  - `eOverdrachtPlugin.openEhrEndpoint`: OpenEHR CDR endpoint (sender only)
- `logsettings.json`: Logging configuration

### HAPI FHIR Configuration

Configuration is in `hapi/src/main/resources/application.yml`:

- `eoverdracht.openFhirEndpoint`: OpenFHIR conversion service endpoint
- `eoverdracht.localFhirEndpoint`: Local FHIR server endpoint
- `eoverdracht.openEhrEndpoint`: OpenEHR CDR endpoint (optional)

### Environment Variables

The demo EHR uses environment variables defined in docker-compose files:

- `REACT_APP_SENDER_FHIR_BASE_URL`: Sender FHIR server URL
- `REACT_APP_RECEIVER_FHIR_BASE_URL`: Receiver FHIR server URL
- `REACT_APP_OPENEHR_BASE_URL`: OpenEHR CDR URL


## License

This project is licensed under the Creative Commons Attribution-NonCommercial 4.0 International License (CC BY-NC 4.0).

**You may NOT use this project for commercial purposes.**

See the [LICENSE](LICENSE) file for full details.

## Credits

Developed by SYNTARIC for the Dutch healthcare community.

## References

- [HL7 FHIR](https://www.hl7.org/fhir/)
- [OpenEHR](https://www.openehr.org/)
- [Nictiz](https://www.nictiz.nl/)
- [Firely Server](https://fire.ly/products/firely-server/)
- [HAPI FHIR](https://hapifhir.io/)
- [EHRbase](https://ehrbase.org/)
- [openFHIR](https://www.open-fhir.com/)
- [Nuts Knooppunt](https://github.com/nuts-foundation/nuts-knooppunt)