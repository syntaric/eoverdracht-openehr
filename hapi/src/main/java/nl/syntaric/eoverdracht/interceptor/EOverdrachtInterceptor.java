package nl.syntaric.eoverdracht.interceptor;

import ca.uhn.fhir.context.FhirContext;
import ca.uhn.fhir.interceptor.api.Hook;
import ca.uhn.fhir.interceptor.api.Interceptor;
import ca.uhn.fhir.interceptor.api.Pointcut;
import ca.uhn.fhir.rest.api.server.RequestDetails;
import ca.uhn.fhir.rest.server.exceptions.BaseServerResponseException;
import ca.uhn.fhir.rest.server.exceptions.InternalErrorException;
import ca.uhn.fhir.rest.server.exceptions.ResourceNotFoundException;
import ca.uhn.fhir.rest.server.exceptions.UnprocessableEntityException;
import org.hl7.fhir.instance.model.api.IBaseOperationOutcome;
import org.hl7.fhir.r4.model.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;

/**
 * HAPI FHIR Interceptor for eOverdracht workflow.
 * Intercepts POST requests to /Task/{id} with empty body and processes eOverdracht notifications.
 */
@Component
@Interceptor
public class EOverdrachtInterceptor {

    private static final Logger logger = LoggerFactory.getLogger(EOverdrachtInterceptor.class);
    private static final String NURSING_HANDOFF_CODE = "11171000146100";
    private static final String SNOMED_SYSTEM = "http://snomed.info/sct";
    private static final String EHRID_SYSTEM = "ehrid";

    @Autowired
    private FhirContext fhirContext;

    @Autowired
    private McsdRouting mcsdRouting;

    @Autowired
    private OpenFhirHttpClient openFhirHttpClient;

    @Autowired
    private EOverdrachtConfig config;

    /**
     * Intercepts incoming requests before processing.
     */
    @Hook(Pointcut.SERVER_INCOMING_REQUEST_PRE_HANDLED)
    public boolean interceptRequest(
            RequestDetails requestDetails,
            HttpServletRequest httpServletRequest,
            HttpServletResponse httpServletResponse) {

        // Only intercept POST requests
        if (!"POST".equalsIgnoreCase(requestDetails.getRequestType().name())) {
            logger.debug("Not a POST request, skipping interception");
            return true;
        }

        String requestPath = requestDetails.getRequestPath();
        logger.info("Intercepted POST request to {}", requestPath);

        // Extract Task ID from path
        String taskId = extractTaskIdFromPath(requestPath);
        if (taskId == null) {
            logger.debug("Not a POST to /Task/{{id}}, continuing with normal processing");
            return true;
        }

        logger.info("Intercepted POST to /Task/{}", taskId);

        // Check if request has a body (normal Task creation)
        byte[] requestContents = requestDetails.loadRequestContents();
        if (requestContents != null && requestContents.length > 0) {
            logger.debug("Request has payload, continuing with normal Task creation processing");
            return true;
        }

        logger.debug("Request has empty body - treating as eOverdracht notification");

        // Process eOverdracht workflow
        try {
            processEOverdrachtNotification(taskId, requestDetails, httpServletResponse);
            // Return false to prevent further processing
            return false;
        } catch (BaseServerResponseException e) {
            throw e;
        } catch (Exception e) {
            logger.error("Error processing eOverdracht notification for Task {}", taskId, e);
            throw new InternalErrorException("Error processing eOverdracht notification: " + e.getMessage(), e);
        }
    }

    private void processEOverdrachtNotification(
            String workflowTaskId,
            RequestDetails requestDetails,
            HttpServletResponse httpServletResponse) throws Exception {

        logger.info("Executing eOverdracht logic for workflow Task ID {}", workflowTaskId);

        // TODO: Determine organization identifier from context or configuration
        // For now, using a hardcoded example - this needs to be replaced
        Identifier orgIdentifier = new Identifier()
                .setSystem("http://fhir.nl/fhir/NamingSystem/ura")
                .setValue("11234567");
        logger.warn("Using hardcoded organization identifier - this should be determined from request context");

        CodeableConcept eoverdrachtServerCapabilities = new CodeableConcept()
                .addCoding(new Coding()
                        .setSystem("http://nuts-foundation.github.io/nl-generic-functions-ig/CodeSystem/nl-gf-data-exchange-capabilities")
                        .setCode("http://nictiz.nl/fhir/CapabilityStatement/eOverdracht-servercapabilities"));

        // Find the FHIR endpoint for the organization
        Endpoint endpoint = mcsdRouting.findEndpoint(orgIdentifier, eoverdrachtServerCapabilities);
        if (endpoint == null) {
            logger.error("Couldn't find endpoint to fetch workflow task from");
            throw new UnprocessableEntityException("Could not find FHIR endpoint for organization");
        }

        logger.info("Fetching workflow Task {} from endpoint {}", workflowTaskId, endpoint.getAddress());

        // Fetch the workflow task from the endpoint
        Task workflowTask = fetchWorkflowTask(endpoint.getAddress(), workflowTaskId);
        if (workflowTask == null) {
            logger.error("Failed to fetch workflow Task {} from endpoint {}", workflowTaskId, endpoint.getAddress());
            throw new ResourceNotFoundException("Workflow Task " + workflowTaskId + " not found at endpoint");
        }

        logger.info("Successfully fetched workflow Task {}", workflowTaskId);

        // Find the OpenEHR endpoint for the same organization
        CodeableConcept openEhrConnectionType = new CodeableConcept()
                .addCoding(new Coding()
                        .setSystem("http://terminology.hl7.org/CodeSystem/endpoint-connection-type")
                        .setCode("openehr"));

        Endpoint openEhrEndpoint = mcsdRouting.findEndpoint(
                orgIdentifier,
                eoverdrachtServerCapabilities,
                openEhrConnectionType);

        if (openEhrEndpoint == null) {
            logger.warn("No OpenEHR endpoint found for organization");
            throw new UnprocessableEntityException("No OpenEHR endpoint found for organization");
        }

        logger.info("Found OpenEHR endpoint at {}", openEhrEndpoint.getAddress());

        // Get the patient reference from the workflow task
        Reference patientReference = workflowTask.getFor();
        if (patientReference == null || !patientReference.hasIdentifier()) {
            logger.warn("Workflow Task has no patient reference in 'for' field");
            throw new UnprocessableEntityException("Workflow Task has no patient reference in 'for' field");
        }

        Identifier patientIdentifier = patientReference.getIdentifier();
        logger.info("Finding EHR ID for patient {}", patientIdentifier);

        String ehrId = findEhrIdForPatient(endpoint.getAddress(), patientIdentifier);
        if (ehrId == null) {
            logger.error("Could not find EHR ID for patient {}", patientIdentifier);
            throw new ResourceNotFoundException("Could not find EHR ID for patient");
        }

        logger.info("Found EHR ID {} for patient", ehrId);

        // Find the nursing handoff composition input
        Task.ParameterComponent compositionInput = findNursingHandoffInput(workflowTask);
        if (compositionInput == null) {
            logger.warn("No nursing handoff composition input found in workflow Task");
            throw new UnprocessableEntityException("No nursing handoff composition input found in workflow Task");
        }

        Reference compositionReference = (Reference) compositionInput.getValue();
        if (compositionReference == null || !compositionReference.hasReference()) {
            logger.warn("Nursing handoff input has no composition reference");
            throw new UnprocessableEntityException("Nursing handoff input has no composition reference");
        }

        // Extract composition UID from the reference
        String compositionUid = extractCompositionUid(compositionReference.getReference());

        logger.info("Fetching composition {} from OpenEHR endpoint", compositionUid);
        String composition = fetchCompositionFromOpenEhr(openEhrEndpoint.getAddress(), ehrId, compositionUid);
        if (composition == null) {
            logger.error("Failed to fetch composition from OpenEHR endpoint");
            throw new ResourceNotFoundException("Failed to fetch composition from OpenEHR endpoint");
        }

        logger.info("Successfully fetched composition from OpenEHR endpoint");

        // Convert OpenEHR composition to FHIR Bundle
        logger.info("Converting OpenEHR composition to FHIR Bundle");
        String fhirBundleJson = openFhirHttpClient.toFhir(composition);
        logger.info("Successfully converted composition to FHIR Bundle");

        // Parse the bundle and add request information to each entry
        Bundle fhirBundle = fhirContext.newJsonParser().parseResource(Bundle.class, fhirBundleJson);
        fhirBundle.setType(Bundle.BundleType.TRANSACTION);

        if (fhirBundle.hasEntry()) {
            for (Bundle.BundleEntryComponent entry : fhirBundle.getEntry()) {
                if (entry.hasResource()) {
                    entry.setRequest(new Bundle.BundleEntryRequestComponent()
                            .setMethod(Bundle.HTTPVerb.POST)
                            .setUrl(entry.getResource().getResourceType().name()));
                }
            }
        }

        // Serialize the modified bundle
        String modifiedBundleJson = fhirContext.newJsonParser().encodeResourceToString(fhirBundle);

        // POST the FHIR Bundle to the local FHIR server
        logger.info("Posting FHIR Bundle to local FHIR server");
        postBundleToFhirServer(modifiedBundleJson);
        logger.info("Successfully posted FHIR Bundle to local FHIR server");

        // Write success response
        writeOperationOutcomeResponse(
                httpServletResponse,
                201,
                OperationOutcome.IssueSeverity.INFORMATION,
                OperationOutcome.IssueType.INFORMATIONAL,
                "eOverdracht notification processed successfully");
    }

    private String extractTaskIdFromPath(String path) {
        // Expected format: /Task/{id} or /fhir/Task/{id}
        String[] segments = path.split("/");
        for (int i = 0; i < segments.length - 1; i++) {
            if ("Task".equalsIgnoreCase(segments[i])) {
                return segments[i + 1];
            }
        }
        return null;
    }

    private Task.ParameterComponent findNursingHandoffInput(Task task) {
        if (!task.hasInput()) {
            return null;
        }

        // Look for input with SNOMED code for nursing handoff report
        for (Task.ParameterComponent input : task.getInput()) {
            if (input.hasType() && input.getType().hasCoding()) {
                for (Coding coding : input.getType().getCoding()) {
                    if (SNOMED_SYSTEM.equals(coding.getSystem()) &&
                            NURSING_HANDOFF_CODE.equals(coding.getCode())) {
                        return input;
                    }
                }
            }
        }
        return null;
    }

    private String findEhrIdForPatient(String fhirEndpointAddress, Identifier patientIdentifier) {
        try {
            // Search for Patient by identifier
            String identifierValue = patientIdentifier.getSystem() + "|" + patientIdentifier.getValue();
            logger.debug("Searching for Patient with identifier: {}", identifierValue);

            String searchUrl = fhirEndpointAddress + "/Patient?identifier=" +
                    java.net.URLEncoder.encode(identifierValue, "UTF-8");

            ca.uhn.fhir.rest.client.api.IGenericClient client = fhirContext.newRestfulGenericClient(fhirEndpointAddress);
            Bundle bundle = client.search()
                    .forResource(Patient.class)
                    .where(Patient.IDENTIFIER.exactly().systemAndIdentifier(
                            patientIdentifier.getSystem(), patientIdentifier.getValue()))
                    .returnBundle(Bundle.class)
                    .execute();

            if (!bundle.hasEntry()) {
                logger.warn("No Patient found with identifier {}", identifierValue);
                return null;
            }

            Patient patient = (Patient) bundle.getEntryFirstRep().getResource();

            // Look for the EHR ID in the patient's identifiers
            for (Identifier identifier : patient.getIdentifier()) {
                if (EHRID_SYSTEM.equals(identifier.getSystem()) && identifier.hasValue()) {
                    logger.info("Found EHR ID: {}", identifier.getValue());
                    return identifier.getValue();
                }
            }

            logger.warn("No identifier with system 'ehrid' found in Patient");
            return null;
        } catch (Exception e) {
            logger.error("Exception finding EHR ID for patient identifier {}|{} from {}",
                    patientIdentifier.getSystem(), patientIdentifier.getValue(), fhirEndpointAddress, e);
            return null;
        }
    }

    private void postBundleToFhirServer(String bundleJson) throws Exception {
        try {
            ca.uhn.fhir.rest.client.api.IGenericClient client =
                    fhirContext.newRestfulGenericClient(config.getLocalFhirEndpoint());

            Bundle bundle = fhirContext.newJsonParser().parseResource(Bundle.class, bundleJson);
            client.transaction().withBundle(bundle).execute();

            logger.debug("Successfully posted Bundle to FHIR server");
        } catch (Exception e) {
            logger.error("Exception posting Bundle to FHIR server", e);
            throw e;
        }
    }

    private String fetchCompositionFromOpenEhr(String openEhrEndpointAddress, String ehrId, String compositionUid) {
        try {
            String url = openEhrEndpointAddress + "/rest/openehr/v1/ehr/" + ehrId + "/composition/" +
                    java.net.URLEncoder.encode(compositionUid, "UTF-8");
            logger.info("Fetching composition from {}", url);

            java.net.http.HttpClient httpClient = java.net.http.HttpClient.newHttpClient();
            java.net.http.HttpRequest request = java.net.http.HttpRequest.newBuilder()
                    .uri(java.net.URI.create(url))
                    .GET()
                    .build();

            java.net.http.HttpResponse<String> response = httpClient.send(request,
                    java.net.http.HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                logger.warn("HTTP {} when fetching Composition {} for EHR {} from {}",
                        response.statusCode(), compositionUid, ehrId, openEhrEndpointAddress);
                return null;
            }

            return response.body();
        } catch (Exception e) {
            logger.error("Exception fetching Composition {} for EHR {} from {}",
                    compositionUid, ehrId, openEhrEndpointAddress, e);
            return null;
        }
    }

    private Task fetchWorkflowTask(String endpointAddress, String taskId) {
        try {
            ca.uhn.fhir.rest.client.api.IGenericClient client = fhirContext.newRestfulGenericClient(endpointAddress);
            Task task = client.read()
                    .resource(Task.class)
                    .withId(taskId)
                    .execute();

            return task;
        } catch (Exception e) {
            logger.error("Exception fetching workflow Task {} from {}", taskId, endpointAddress, e);
            return null;
        }
    }

    private String extractCompositionUid(String reference) {
        // Extract UID from reference (e.g., "Composition/uid" -> "uid")
        if (reference.contains("/")) {
            String[] parts = reference.split("/");
            return parts[parts.length - 1];
        }
        return reference;
    }

    private void writeOperationOutcomeResponse(
            HttpServletResponse httpServletResponse,
            int statusCode,
            OperationOutcome.IssueSeverity severity,
            OperationOutcome.IssueType code,
            String diagnostics) throws IOException {

        OperationOutcome outcome = new OperationOutcome();
        outcome.addIssue()
                .setSeverity(severity)
                .setCode(code)
                .setDiagnostics(diagnostics);

        String outcomeJson = fhirContext.newJsonParser().encodeResourceToString(outcome);

        httpServletResponse.setStatus(statusCode);
        httpServletResponse.setContentType("application/fhir+json");
        httpServletResponse.getWriter().write(outcomeJson);
        httpServletResponse.getWriter().flush();
    }
}
