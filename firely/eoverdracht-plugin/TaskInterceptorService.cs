using System.Text;
using Hl7.Fhir.Model;
using Hl7.Fhir.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Vonk.Core.Common;
using Vonk.Core.Context;
using Vonk.Core.Context.Http;
using Task = System.Threading.Tasks.Task;

namespace EOverdrachtAndOpenEhr;

public class TaskInterceptorService
{
    private readonly ILogger<TaskInterceptorService> _logger;
    private readonly RequestDelegate _next;
    private readonly OpenFhirHttpClient _openFhirHttpClient;
    private readonly IHttpClientFactory _httpClientFactory;

    public TaskInterceptorService(RequestDelegate next,
        ILogger<TaskInterceptorService> logger,
        OpenFhirHttpClient openFhirHttpClient,
        IHttpClientFactory httpClientFactory)
    {
        _logger = logger;
        _next = next;
        _openFhirHttpClient = openFhirHttpClient;
        _httpClientFactory = httpClientFactory;
    }

    public async Task InvokeAsync(HttpContext httpContext, McsdRouting mcsdRouting)
    {
        // Guard: Check if this is a POST request
        if (!httpContext.Request.Method.Equals("POST", StringComparison.OrdinalIgnoreCase))
        {
            _logger.LogDebug("Not a POST request, skipping interception.");
            await _next(httpContext);
            return;
        }

        _logger.LogInformation("Intercepted POST Request to {Path}", httpContext.Request.Path);
        var vonkContext = httpContext.Vonk();
        var (request, args, response) = vonkContext.Parts();

        // Extract the Task ID from the URL path (e.g., POST /Task/123 -> "123")
        var workflowTaskId = ExtractTaskIdFromPath(httpContext.Request.Path);
        if (string.IsNullOrEmpty(workflowTaskId))
        {
            _logger.LogDebug("Not a POST to /Task/{{id}}, continuing with normal processing.");
            await _next(httpContext);
            return;
        }

        _logger.LogInformation("Intercepted POST to /Task/{TaskId}", workflowTaskId);

        // Guard: If there's a payload, this is normal Task creation - continue with normal processing
        if (request.TryGetPayload(out IResource payload))
        {
            _logger.LogDebug("Request has payload, continuing with normal Task creation processing.");
            await _next(httpContext);
            return;
        }

        _logger.LogDebug("Request has empty body - treating as eOverdracht notification");

        // Process the eOverdracht workflow
        try
        {
            // Execute eOverdracht custom logic
            _logger.LogInformation("Executing eOverdracht logic for workflow Task ID {TaskId}", workflowTaskId);

            // Mark the request as handled to prevent normal storage
            args.Handled();

            // TODO: Determine organization identifier from context or configuration
            // For now, using a hardcoded example - this needs to be replaced
            var orgIdentifier = new Identifier("http://fhir.nl/fhir/NamingSystem/ura", "11234567");
            _logger.LogWarning(
                "Using hardcoded organization identifier - this should be determined from request context");

            var eoverdrachtServerCapabilitiesEndpoint = new CodeableConcept(
                "http://nuts-foundation.github.io/nl-generic-functions-ig/CodeSystem/nl-gf-data-exchange-capabilities",
                "http://nictiz.nl/fhir/CapabilityStatement/eOverdracht-servercapabilities");

            var endpoint =
                await mcsdRouting.FindEndpoint(orgIdentifier, eoverdrachtServerCapabilitiesEndpoint, vonkContext);
            if (endpoint == null)
            {
                _logger.LogCritical("Couldn't find endpoint to fetch workflow task from.");
                await WriteOperationOutcomeResponse(httpContext, 400,
                    OperationOutcome.IssueSeverity.Error,
                    OperationOutcome.IssueType.NotFound,
                    "Could not find FHIR endpoint for organization");
                return;
            }

            _logger.LogInformation("Fetching workflow Task {TaskId} from endpoint {Endpoint}",
                workflowTaskId, endpoint.Address);

            try
            {
                // Fetch the workflow task from the endpoint using the ID from the URL
                var workflowTask = await FetchWorkflowTask(endpoint.Address, workflowTaskId);

                if (workflowTask == null)
                {
                    _logger.LogError("Failed to fetch workflow Task {TaskId} from endpoint {Endpoint}",
                        workflowTaskId, endpoint.Address);
                    await WriteOperationOutcomeResponse(httpContext, 404,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.NotFound,
                        $"Workflow Task {workflowTaskId} not found at endpoint");
                    return;
                }

                _logger.LogInformation("Successfully fetched workflow Task {TaskId}", workflowTaskId);

                // Find the OpenEHR endpoint for the same organization
                var openEhrConnectionType = new CodeableConcept(
                    "http://terminology.hl7.org/CodeSystem/endpoint-connection-type",
                    "openehr");

                var openEhrEndpoint = await mcsdRouting.FindEndpoint(
                    orgIdentifier,
                    eoverdrachtServerCapabilitiesEndpoint,
                    openEhrConnectionType,
                    vonkContext);

                if (openEhrEndpoint == null)
                {
                    _logger.LogWarning("No OpenEHR endpoint found for organization");
                    await WriteOperationOutcomeResponse(httpContext, 400,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.NotFound,
                        "No OpenEHR endpoint found for organization");
                    return;
                }

                _logger.LogInformation("Found OpenEHR endpoint at {Address}", openEhrEndpoint.Address);

                // Get the patient reference from the workflow task
                var patientReference = workflowTask.For?.Identifier;
                if (patientReference == null)
                {
                    _logger.LogWarning("Workflow Task has no patient reference in 'for' field");
                    await WriteOperationOutcomeResponse(httpContext, 400,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.Required,
                        "Workflow Task has no patient reference in 'for' field");
                    return;
                }

                _logger.LogInformation("Finding EHR ID for patient {PatientReference}", patientReference);
                var ehrId = await FindEhrIdForPatient(endpoint.Address, patientReference);
                if (string.IsNullOrEmpty(ehrId))
                {
                    _logger.LogError("Could not find EHR ID for patient {PatientReference}", patientReference);
                    await WriteOperationOutcomeResponse(httpContext, 404,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.NotFound,
                        "Could not find EHR ID for patient");
                    return;
                }

                _logger.LogInformation("Found EHR ID {EhrId} for patient", ehrId);

                // Find the local patient logical ID for Consent.subject
                _logger.LogInformation("Finding local Patient logical ID for patient {PatientReference}", patientReference);
                var localPatientId = await FindLocalPatientLogicalId(patientReference);
                if (string.IsNullOrEmpty(localPatientId))
                {
                    _logger.LogError("Could not find local Patient logical ID for patient {PatientReference}", patientReference);
                    await WriteOperationOutcomeResponse(httpContext, 404,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.NotFound,
                        "Could not find local Patient logical ID");
                    return;
                }

                _logger.LogInformation("Found local Patient logical ID {PatientId} for patient", localPatientId);

                // Find the nursing handoff composition input
                var compositionInput = FindNursingHandoffInput(workflowTask);
                if (compositionInput == null)
                {
                    _logger.LogWarning("No nursing handoff composition input found in workflow Task");
                    await WriteOperationOutcomeResponse(httpContext, 400,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.Required,
                        "No nursing handoff composition input found in workflow Task");
                    return;
                }

                var compositionReference = (compositionInput.Value as ResourceReference)?.Reference;
                if (string.IsNullOrEmpty(compositionReference))
                {
                    _logger.LogWarning("Nursing handoff input has no composition reference");
                    await WriteOperationOutcomeResponse(httpContext, 400,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.Required,
                        "Nursing handoff input has no composition reference");
                    return;
                }

                // Extract composition UID from the reference (e.g., "Composition/uid" -> "uid")
                var compositionUid = compositionReference.Contains('/')
                    ? compositionReference.Split('/').Last()
                    : compositionReference;

                _logger.LogInformation("Fetching composition {CompositionUid} from OpenEHR endpoint", compositionUid);
                var composition = await FetchCompositionFromOpenEhr(openEhrEndpoint.Address, ehrId, compositionUid);
                if (composition == null)
                {
                    _logger.LogError("Failed to fetch composition from OpenEHR endpoint");
                    await WriteOperationOutcomeResponse(httpContext, 404,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.NotFound,
                        "Failed to fetch composition from OpenEHR endpoint");
                    return;
                }

                _logger.LogInformation("Successfully fetched composition from OpenEHR endpoint");

                try
                {
                    // Convert OpenEHR composition to FHIR Bundle
                    _logger.LogInformation("Converting OpenEHR composition to FHIR Bundle");
                    var fhirBundleJson = await _openFhirHttpClient.toFhir(composition);
                    _logger.LogInformation("Successfully converted composition to FHIR Bundle");

                    // Parse the bundle and add request information to each entry
                    var parserSettings = new ParserSettings
                    {
                        PermissiveParsing = true
                    };
                    var parser = new FhirJsonParser(parserSettings);
                    var fhirBundle = parser.Parse<Bundle>(fhirBundleJson);
                    fhirBundle.Type = Bundle.BundleType.Transaction;
                    if (fhirBundle.Entry != null)
                    {
                        foreach (var entry in fhirBundle.Entry)
                        {
                            if (entry.Resource != null)
                            {
                                // Set Consent.subject to local patient reference
                                if (entry.Resource is Consent consent)
                                {
                                    consent.Patient = new ResourceReference($"Patient/{localPatientId}");
                                    _logger.LogInformation("Set Consent.patient to Patient/{PatientId}", localPatientId);
                                }

                                entry.Request = new Bundle.RequestComponent
                                {
                                    Method = Bundle.HTTPVerb.POST,
                                    Url = entry.Resource.TypeName
                                };
                            }
                        }
                    }

                    // Serialize the modified bundle back to JSON
                    var serializer = new FhirJsonSerializer();
                    var modifiedBundleJson = serializer.SerializeToString(fhirBundle);

                    // POST the FHIR Bundle to the local FHIR server
                    _logger.LogInformation("Posting FHIR Bundle to local FHIR server; {FhirBundle}", modifiedBundleJson);
                    await PostBundleToFhirServer(modifiedBundleJson);
                    _logger.LogInformation("Successfully posted FHIR Bundle to local FHIR server");
                }
                catch (Exception conversionEx)
                {
                    _logger.LogError(conversionEx, "Error converting composition to FHIR or posting to FHIR server");
                    await WriteOperationOutcomeResponse(httpContext, 500,
                        OperationOutcome.IssueSeverity.Error,
                        OperationOutcome.IssueType.Exception,
                        $"Error converting composition to FHIR or posting to FHIR server: {conversionEx.Message}");
                    return;
                }

                await WriteOperationOutcomeResponse(httpContext, 201,
                    OperationOutcome.IssueSeverity.Information,
                    OperationOutcome.IssueType.Informational,
                    "eOverdracht notification processed successfully");
            }
            catch (Exception fetchEx)
            {
                _logger.LogError(fetchEx, "Error processing eOverdracht notification for Task {TaskId}",
                    workflowTaskId);
                await WriteOperationOutcomeResponse(httpContext, 500,
                    OperationOutcome.IssueSeverity.Error,
                    OperationOutcome.IssueType.Exception,
                    $"Error processing eOverdracht notification: {fetchEx.Message}");
            }
            // Request is handled - do NOT call next middleware
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error processing eOverdracht Task: {TaskId}", workflowTaskId);
            // Let normal processing continue on error
            await _next(httpContext);
        }
    }

    private async Task WriteOperationOutcomeResponse(
        HttpContext httpContext,
        int statusCode,
        OperationOutcome.IssueSeverity severity,
        OperationOutcome.IssueType code,
        string diagnostics)
    {
        var operationOutcome = new OperationOutcome
        {
            Issue = new List<OperationOutcome.IssueComponent>
            {
                new()
                {
                    Severity = severity,
                    Code = code,
                    Diagnostics = diagnostics
                }
            }
        };

        var serializer = new FhirJsonSerializer();
        var operationOutcomeJson = serializer.SerializeToString(operationOutcome);

        httpContext.Response.StatusCode = statusCode;
        httpContext.Response.ContentType = "application/fhir+json";
        await httpContext.Response.WriteAsync(operationOutcomeJson);
    }

    private string? ExtractTaskIdFromPath(string path)
    {
        // Expected format: /Task/{id} or /administration/Task/{id}
        // Extract the ID from the path
        var segments = path.Split('/', StringSplitOptions.RemoveEmptyEntries);

        // Find "Task" segment and get the next one
        for (int i = 0; i < segments.Length - 1; i++)
        {
            if (segments[i].Equals("Task", StringComparison.OrdinalIgnoreCase))
            {
                return segments[i + 1];
            }
        }

        return null;
    }

    private Hl7.Fhir.Model.Task.ParameterComponent? FindNursingHandoffInput(Hl7.Fhir.Model.Task task)
    {
        if (task.Input == null || !task.Input.Any())
            return null;

        // Look for input with SNOMED code "11171000146100" (nursing handoff report)
        return task.Input.FirstOrDefault(input =>
            input.Type?.Coding?.Any(coding =>
                coding.System == "http://snomed.info/sct" &&
                coding.Code == "11171000146100") == true);
    }

    private async Task<Patient?> SearchPatientByIdentifier(HttpClient httpClient, Identifier patientIdentifier, string context)
    {
        try
        {
            // Build the identifier query parameter
            var identifierValue = $"{patientIdentifier.System}|{patientIdentifier.Value}";
            _logger.LogDebug("Searching for {Context} Patient with identifier: {Identifier}", context, identifierValue);

            // Search for Patient by identifier
            var response = await httpClient.GetAsync($"Patient?identifier={Uri.EscapeDataString(identifierValue)}");

            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning(
                    "HTTP {StatusCode} when searching for {Context} Patient with identifier {Identifier}",
                    response.StatusCode, context, identifierValue);
                return null;
            }

            // Parse the Bundle response
            var bundleJson = await response.Content.ReadAsStringAsync();
            var parser = new FhirJsonParser();
            var bundle = parser.Parse<Bundle>(bundleJson);

            if (bundle.Entry == null || !bundle.Entry.Any())
            {
                _logger.LogWarning("No {Context} Patient found with identifier {Identifier}", context, identifierValue);
                return null;
            }

            // Get the first Patient from the search results
            var patient = bundle.Entry.First().Resource as Patient;
            if (patient == null)
            {
                _logger.LogWarning("First entry in Bundle is not a Patient resource");
                return null;
            }

            return patient;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Exception searching for {Context} Patient with identifier {System}|{Value}",
                context, patientIdentifier.System, patientIdentifier.Value);
            return null;
        }
    }

    private async Task<string?> FindEhrIdForPatient(string fhirEndpointAddress, Identifier patientIdentifier)
    {
        var httpClient = _httpClientFactory.CreateClient();
        httpClient.BaseAddress = new Uri(fhirEndpointAddress);

        var patient = await SearchPatientByIdentifier(httpClient, patientIdentifier, "remote");
        if (patient == null)
            return null;

        // Look for the EHR ID in the patient's identifiers with system "ehrid"
        var ehrIdentifier = patient.Identifier?.FirstOrDefault(id => id.System == "ehrid");

        if (ehrIdentifier != null && !string.IsNullOrEmpty(ehrIdentifier.Value))
        {
            _logger.LogInformation("Found EHR ID: {EhrId}", ehrIdentifier.Value);
            return ehrIdentifier.Value;
        }

        _logger.LogWarning("No identifier with system 'ehrid' found in Patient");
        return null;
    }

    private async Task<string?> FindLocalPatientLogicalId(Identifier patientIdentifier)
    {
        var httpClient = _httpClientFactory.CreateClient("LocalFhir");

        var patient = await SearchPatientByIdentifier(httpClient, patientIdentifier, "local");
        if (patient == null)
            return null;

        _logger.LogInformation("Found local Patient logical ID: {PatientId}", patient.Id);
        return patient.Id;
    }

    private async Task PostBundleToFhirServer(string bundleJson)
    {
        try
        {
            var httpClient = _httpClientFactory.CreateClient("LocalFhir");

            var content = new StringContent(bundleJson, Encoding.UTF8, "application/fhir+json");
            var response = await httpClient.PostAsync("", content);

            if (!response.IsSuccessStatusCode)
            {
                var errorContent = await response.Content.ReadAsStringAsync();
                _logger.LogError("Failed to POST Bundle to FHIR server. Status: {StatusCode}, Response: {Response}",
                    response.StatusCode, errorContent);
                response.EnsureSuccessStatusCode();
            }

            _logger.LogDebug("Successfully posted Bundle to FHIR server");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Exception posting Bundle to FHIR server");
            throw;
        }
    }

    private async Task<string?> FetchCompositionFromOpenEhr(string openEhrEndpointAddress, string ehrId,
        string compositionUid)
    {
        try
        {
            // Create HTTP client to call the OpenEHR endpoint
            var httpClient = _httpClientFactory.CreateClient();

            // Ensure the base address has a trailing slash for proper path combination
            var baseUri = openEhrEndpointAddress.EndsWith("/")
                ? new Uri(openEhrEndpointAddress)
                : new Uri(openEhrEndpointAddress + "/");
            httpClient.BaseAddress = baseUri;

            // URL-encode the composition UID
            var encodedCompositionUid = Uri.EscapeDataString(compositionUid);

            // Make GET request to fetch the composition
            var url = $"rest/openehr/v1/ehr/{ehrId}/composition/{encodedCompositionUid}";
            _logger.LogInformation("Fetching composition from {Url} with base {Base}", url, httpClient.BaseAddress);
            var response = await httpClient.GetAsync(url);

            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning(
                    "HTTP {StatusCode} when fetching Composition {CompositionUid} for EHR {EhrId} from {Endpoint}",
                    response.StatusCode, compositionUid, ehrId, openEhrEndpointAddress);
                return null;
            }

            // Return the composition as JSON string
            var compositionJson = await response.Content.ReadAsStringAsync();
            return compositionJson;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Exception fetching Composition {CompositionUid} for EHR {EhrId} from {Endpoint}",
                compositionUid, ehrId, openEhrEndpointAddress);
            return null;
        }
    }

    private async Task<Hl7.Fhir.Model.Task?> FetchWorkflowTask(string endpointAddress, string taskId)
    {
        try
        {
            // Create HTTP client to call the endpoint
            var httpClient = _httpClientFactory.CreateClient();
            httpClient.BaseAddress = new Uri(endpointAddress);

            // Make GET request to /Task/{id}
            var response = await httpClient.GetAsync($"Task/{taskId}");

            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("HTTP {StatusCode} when fetching Task {TaskId} from {Endpoint}",
                    response.StatusCode, taskId, endpointAddress);
                return null;
            }

            // Parse the response as a FHIR Task
            var jsonContent = await response.Content.ReadAsStringAsync();
            var parser = new FhirJsonParser();
            var workflowTask = parser.Parse<Hl7.Fhir.Model.Task>(jsonContent);

            return workflowTask;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Exception fetching workflow Task {TaskId} from {Endpoint}",
                taskId, endpointAddress);
            return null;
        }
    }
}