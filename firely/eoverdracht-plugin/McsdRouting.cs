using Hl7.Fhir.ElementModel;
using Hl7.Fhir.Model;
using Microsoft.Extensions.Logging;
using Vonk.Core.Common;
using Vonk.Core.Context;
using Vonk.Core.ElementModel;
using Vonk.Core.Repository;

namespace EOverdrachtAndOpenEhr;

/// <summary>
/// Mobile Care Services Discovery (mCSD) routing implementation.
/// Handles finding endpoints based on Organization identifiers and payload types.
/// </summary>
public class McsdRouting
{
    private readonly ISearchRepository _searchRepository;
    private readonly ILogger<McsdRouting> _logger;

    public McsdRouting(
        ISearchRepository searchRepository,
        ILogger<McsdRouting> logger)
    {
        _searchRepository = searchRepository;
        _logger = logger;
    }

    /// <summary>
    /// Finds an Endpoint for an Organization identified by the given identifier,
    /// filtered by the specified payload type.
    /// </summary>
    /// <param name="organizationIdentifier">The identifier to search for the Organization</param>
    /// <param name="payloadType">The payload type to filter Endpoints</param>
    /// <returns>The matching Endpoint, or null if not found</returns>
    public async Task<Endpoint?> FindEndpoint(Identifier organizationIdentifier, CodeableConcept payloadType,
        IVonkContext vonkBaseContext)
    {
        try
        {
            // Search for Organization by identifier
            var organization = await FindOrganizationByIdentifier(organizationIdentifier, vonkBaseContext);
            if (organization == null)
            {
                _logger.LogWarning("Organization not found for identifier {System}|{Value}",
                    organizationIdentifier.System, organizationIdentifier.Value);
                return null;
            }

            _logger.LogInformation("Found Organization {Id}", organization.Id);

            // Find Endpoints referenced by the Organization
            var endpoint = await FindEndpointByOrganizationAndPayloadType(organization, payloadType, null, vonkBaseContext);
            if (endpoint == null)
            {
                _logger.LogWarning("No Endpoint found for Organization {Id} with payload type {PayloadType}",
                    organization.Id, payloadType.Coding?.FirstOrDefault()?.Code);
                return null;
            }

            _logger.LogInformation("Found Endpoint {Id} with address {Address}",
                endpoint.Id, endpoint.Address);

            return endpoint;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error finding endpoint for organization identifier {System}|{Value}",
                organizationIdentifier.System, organizationIdentifier.Value);
            throw;
        }
    }

    /// <summary>
    /// Finds an Endpoint for an Organization identified by the given identifier,
    /// filtered by the specified payload type and connection type.
    /// </summary>
    /// <param name="organizationIdentifier">The identifier to search for the Organization</param>
    /// <param name="payloadType">The payload type to filter Endpoints</param>
    /// <param name="connectionType">The connection type to filter Endpoints</param>
    /// <returns>The matching Endpoint, or null if not found</returns>
    public async Task<Endpoint?> FindEndpoint(Identifier organizationIdentifier, CodeableConcept payloadType,
        CodeableConcept connectionType, IVonkContext vonkBaseContext)
    {
        try
        {
            // Search for Organization by identifier
            var organization = await FindOrganizationByIdentifier(organizationIdentifier, vonkBaseContext);
            if (organization == null)
            {
                _logger.LogWarning("Organization not found for identifier {System}|{Value}",
                    organizationIdentifier.System, organizationIdentifier.Value);
                return null;
            }

            _logger.LogInformation("Found Organization {Id}", organization.Id);

            // Find Endpoints referenced by the Organization
            var endpoint = await FindEndpointByOrganizationAndPayloadType(organization, payloadType, connectionType, vonkBaseContext);
            if (endpoint == null)
            {
                _logger.LogWarning("No Endpoint found for Organization {Id} with payload type {PayloadType} and connection type {ConnectionType}",
                    organization.Id, payloadType.Coding?.FirstOrDefault()?.Code, connectionType?.Coding?.FirstOrDefault()?.Code);
                return null;
            }

            _logger.LogInformation("Found Endpoint {Id} with address {Address}",
                endpoint.Id, endpoint.Address);

            return endpoint;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error finding endpoint for organization identifier {System}|{Value}",
                organizationIdentifier.System, organizationIdentifier.Value);
            throw;
        }
    }

    private async Task<Organization?> FindOrganizationByIdentifier(Identifier identifier, IVonkContext vonkBaseContext)
    {
        // Build search arguments for Organization by identifier
        var identifierValue = $"{identifier.System}|{identifier.Value}";
        _logger.LogInformation("Searching for Organization with identifier: {Identifier}", identifierValue);

        var searchArgs = new ArgumentCollection();
        searchArgs.AddArgument(new Argument(ArgumentSource.Internal, ArgumentNames.resourceType, "Organization"));
        searchArgs.AddArgument(new Argument(ArgumentSource.Internal, "identifier", identifierValue));

        // Execute search with proper options
        var searchOptions = SearchOptions.Latest(
            vonkBaseContext.ServerBase,
            informationModel: vonkBaseContext.InformationModel
        ).WithFullAccess();

        var searchResult = await _searchRepository.Search(searchArgs, searchOptions);

        // Return the first matching Organization
        var resource = searchResult.FirstOrDefault();
        if (resource == null)
        {
            _logger.LogWarning("No Organization found for identifier {Identifier}", identifierValue);
            return null;
        }

        // Convert IResource to POCO Organization
        return resource.ToPoco() as Organization;
    }

    private async Task<Endpoint?> FindEndpointByOrganizationAndPayloadType(
        Organization organization,
        CodeableConcept payloadType,
        CodeableConcept? connectionType,
        IVonkContext vonkBaseContext)
    {
        // Get Endpoint references from the Organization
        var endpointReferences = organization.Endpoint;
        if (!endpointReferences.Any())
        {
            _logger.LogDebug("Organization {Id} has no Endpoint references", organization.Id);
            return null;
        }

        // Search for Endpoints referenced by the Organization
        foreach (var endpointRef in endpointReferences)
        {
            var endpoint = await GetEndpointById(endpointRef.Reference, vonkBaseContext);
            if (endpoint == null)
                continue;

            // Check if the endpoint has the required payload type
            if (!HasMatchingPayloadType(endpoint, payloadType))
                continue;

            // Check if the endpoint has the required connection type (if specified)
            if (connectionType != null && !HasMatchingConnectionType(endpoint, connectionType))
                continue;

            return endpoint;
        }

        return null;
    }

    private async Task<Endpoint?> GetEndpointById(string reference, IVonkContext vonkBaseContext)
    {
        try
        {
            // Extract the ID from the reference (e.g., "Endpoint/123" -> "123")
            var id = reference.Split('/').LastOrDefault();
            if (string.IsNullOrEmpty(id))
                return null;

            var searchArgs = new ArgumentCollection();
            searchArgs.AddArgument(new Argument(ArgumentSource.Internal, ArgumentNames.resourceType, "Endpoint"));
            searchArgs.AddArgument(new Argument(ArgumentSource.Internal, "_id", id));

            var searchResult = await _searchRepository.Search(searchArgs, SearchOptions.Latest(
                vonkBaseContext.ServerBase,
                informationModel: vonkBaseContext.InformationModel
            ).WithFullAccess());

            // Convert IResource to POCO Endpoint
            var resource = searchResult.FirstOrDefault();
            return resource?.ToPoco() as Endpoint;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error retrieving Endpoint {Reference}", reference);
            return null;
        }
    }

    private bool HasMatchingPayloadType(Endpoint endpoint, CodeableConcept payloadType)
    {
        if (endpoint.PayloadType == null || !endpoint.PayloadType.Any())
            return false;

        var targetCoding = payloadType.Coding?.FirstOrDefault();
        if (targetCoding == null)
            return false;

        // Check if any of the endpoint's payload types match the target
        return endpoint.PayloadType.Any(pt =>
            pt.Coding?.Any(coding =>
                coding.System == targetCoding.System &&
                coding.Code == targetCoding.Code) == true);
    }

    private bool HasMatchingConnectionType(Endpoint endpoint, CodeableConcept connectionType)
    {
        if (endpoint.ConnectionType == null)
            return false;

        var targetCoding = connectionType.Coding?.FirstOrDefault();
        if (targetCoding == null)
            return false;

        // Check if the endpoint's connection type matches the target
        // Note: Endpoint.ConnectionType is a Coding, not a CodeableConcept
        return endpoint.ConnectionType.System == targetCoding.System &&
               endpoint.ConnectionType.Code == targetCoding.Code;
    }
}