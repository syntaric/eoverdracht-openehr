# eOverdracht HAPI FHIR Interceptor

⚠️ **EXPERIMENTAL - NOT YET TESTED**

This is a HAPI FHIR interceptor that implements the same eOverdracht and OpenEHR integration logic as the Firely plugin. It intercepts POST requests to `/Task/{id}` with empty bodies and processes eOverdracht notifications.

**Current Status**: This interceptor has been developed but not yet tested. The primary tested implementation is the Firely Server plugin (see `../firely/`). Additional setup and integration testing is required before this HAPI implementation can be used for testing.

## Overview

The interceptor handles the following workflow:

1. Intercepts POST requests to `/Task/{id}` with empty body (eOverdracht notification)
2. Uses mCSD (Mobile Care Services Discovery) to find the appropriate FHIR endpoint for the organization
3. Fetches the workflow Task from the remote FHIR endpoint
4. Extracts patient information and finds the corresponding EHR ID
5. Locates the OpenEHR endpoint for the organization
6. Fetches the nursing handoff composition from the OpenEHR CDR
7. Converts the OpenEHR composition to a FHIR Bundle using OpenFHIR
8. Posts the FHIR Bundle to the local FHIR server

## Components

### EOverdrachtInterceptor
Main interceptor class that hooks into HAPI FHIR's request processing pipeline using the `SERVER_INCOMING_REQUEST_PRE_HANDLED` pointcut.

### McsdRouting
Implements Mobile Care Services Discovery (mCSD) routing logic to find endpoints based on Organization identifiers and payload types.

### OpenFhirHttpClient
HTTP client for communicating with the OpenFHIR service to convert between OpenEHR compositions and FHIR Bundles.

### EOverdrachtConfig
Configuration properties class for the interceptor.

## Configuration

Configure the interceptor in your `application.yml`:

```yaml
eoverdracht:
  # OpenFHIR endpoint for converting between OpenEHR and FHIR
  openFhirEndpoint: http://receiver-openfhir:8080

  # Local FHIR server endpoint
  localFhirEndpoint: http://receiver-fhir:8080/fhir

  # OpenEHR CDR endpoint (optional, for reference)
  openEhrEndpoint: http://sender-cdr:8080/ehrbase

  # FHIRPath criteria for identifying eOverdracht tasks
  fhirPathCriteria: "Task.code.coding.where(system='http://fhir.nl/fhir/NamingSystem/TaskCode').code='pull-notification'"
```

## Building

Build the interceptor using Maven:

```bash
cd hapi
mvn clean package
```

This will create a JAR file in `target/eoverdracht-hapi-interceptor-1.0.0.jar`.

## Installation

⚠️ **Important**: Before attempting installation, note that this interceptor requires significant additional work:

1. **Custom Docker Image**: The standard HAPI FHIR Docker image does not include this interceptor
2. **Integration Testing**: The interceptor needs to be tested with the complete eOverdracht workflow
3. **Dependency Resolution**: Spring Boot auto-configuration may require additional setup
4. **Configuration Validation**: The application.yml configuration needs validation with a running HAPI instance

### TODO: Steps Required for Testing

The following work is needed before this can be used:

1. **Create Custom HAPI FHIR Server**:
   - Create a Spring Boot application with HAPI FHIR JPA starter
   - Add this interceptor as a dependency
   - Configure component scanning to register the interceptor

2. **Build Custom Docker Image**:
   - Create a multi-stage Dockerfile
   - Include the interceptor JAR and dependencies
   - Configure Spring Boot to load the interceptor

3. **Integration Testing**:
   - Test with the complete eOverdracht workflow
   - Validate mCSD routing functionality
   - Test OpenFHIR conversion integration
   - Verify Task interception logic

### Proposed Installation (Not Yet Tested)

#### Option 1: Add as Maven Dependency

If you're building a custom HAPI FHIR server, add this as a dependency in your `pom.xml`:

```xml
<dependency>
    <groupId>nl.syntaric</groupId>
    <artifactId>eoverdracht-hapi-interceptor</artifactId>
    <version>1.0.0</version>
</dependency>
```

The interceptor should be automatically registered if you're using Spring Boot component scanning.

#### Option 2: Manual Registration

If you need to manually register the interceptor:

```java
@Configuration
public class FhirServerConfig {

    @Autowired
    private EOverdrachtInterceptor eOverdrachtInterceptor;

    @Bean
    public IRestfulServerDefaults restfulServerDefaults(IInterceptorService interceptorService) {
        interceptorService.registerInterceptor(eOverdrachtInterceptor);
        return new RestfulServerDefaults();
    }
}
```

#### Option 3: Docker Integration (Proposed)

To use this interceptor with the Docker setup, you'll need to create a custom HAPI FHIR image:

1. Create a `Dockerfile` in the `hapi` directory:

```dockerfile
FROM hapiproject/hapi:latest

# Copy the interceptor JAR
COPY target/eoverdracht-hapi-interceptor-1.0.0.jar /app/extra-classes/

# Copy configuration
COPY src/main/resources/application.yml /app/config/
```

2. Build the custom image:

```bash
cd hapi
mvn clean package
docker build -t eoverdracht-hapi-fhir:latest .
```

3. Update `docker-compose.hapi.yml` to use the custom image:

```yaml
sender-fhir:
  image: eoverdracht-hapi-fhir:latest
  # ... rest of configuration
```

**Note**: This approach has not been tested and may require additional configuration.

## Requirements

- Java 17 or higher
- HAPI FHIR 7.6.0 or compatible version
- Spring Boot 3.2.0 or compatible version
- Access to OpenFHIR service for conversion
- Access to OpenEHR CDR

## Testing

To test the interceptor:

1. Ensure all required services are running (HAPI FHIR, OpenFHIR, OpenEHR CDR)
2. Create an Organization with Endpoints in the FHIR server
3. Create a Patient with an `ehrid` identifier
4. Send a POST request to `/Task/{taskId}` with an empty body

```bash
curl -X POST http://localhost:8082/fhir/Task/example-task-id \
  -H "Content-Type: application/fhir+json"
```

The interceptor should:
- Fetch the workflow Task from the remote endpoint
- Find the EHR ID for the patient
- Fetch the composition from OpenEHR
- Convert it to FHIR and post to the local server

## Troubleshooting

Enable debug logging in your `application.yml`:

```yaml
logging:
  level:
    nl.syntaric.eoverdracht.interceptor: DEBUG
```

This will provide detailed logs of the interceptor's processing.