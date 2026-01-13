package nl.syntaric.eoverdracht.interceptor;

import ca.uhn.fhir.context.FhirContext;
import ca.uhn.fhir.rest.client.api.IGenericClient;
import org.hl7.fhir.r4.model.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Mobile Care Services Discovery (mCSD) routing implementation.
 * Handles finding endpoints based on Organization identifiers and payload types.
 */
@Component
public class McsdRouting {

    private static final Logger logger = LoggerFactory.getLogger(McsdRouting.class);

    @Autowired
    private FhirContext fhirContext;

    @Autowired
    private EOverdrachtConfig config;

    /**
     * Finds an Endpoint for an Organization identified by the given identifier,
     * filtered by the specified payload type.
     *
     * @param organizationIdentifier The identifier to search for the Organization
     * @param payloadType The payload type to filter Endpoints
     * @return The matching Endpoint, or null if not found
     */
    public Endpoint findEndpoint(Identifier organizationIdentifier, CodeableConcept payloadType) {
        return findEndpoint(organizationIdentifier, payloadType, null);
    }

    /**
     * Finds an Endpoint for an Organization identified by the given identifier,
     * filtered by the specified payload type and connection type.
     *
     * @param organizationIdentifier The identifier to search for the Organization
     * @param payloadType The payload type to filter Endpoints
     * @param connectionType The connection type to filter Endpoints (optional)
     * @return The matching Endpoint, or null if not found
     */
    public Endpoint findEndpoint(
            Identifier organizationIdentifier,
            CodeableConcept payloadType,
            CodeableConcept connectionType) {

        try {
            // Search for Organization by identifier
            Organization organization = findOrganizationByIdentifier(organizationIdentifier);
            if (organization == null) {
                logger.warn("Organization not found for identifier {}|{}",
                        organizationIdentifier.getSystem(), organizationIdentifier.getValue());
                return null;
            }

            logger.info("Found Organization {}", organization.getId());

            // Find Endpoints referenced by the Organization
            Endpoint endpoint = findEndpointByOrganizationAndPayloadType(
                    organization, payloadType, connectionType);

            if (endpoint == null) {
                String payloadCode = payloadType.getCodingFirstRep().getCode();
                String connectionCode = connectionType != null ?
                        connectionType.getCodingFirstRep().getCode() : "N/A";
                logger.warn("No Endpoint found for Organization {} with payload type {} and connection type {}",
                        organization.getId(), payloadCode, connectionCode);
                return null;
            }

            logger.info("Found Endpoint {} with address {}", endpoint.getId(), endpoint.getAddress());
            return endpoint;

        } catch (Exception e) {
            logger.error("Error finding endpoint for organization identifier {}|{}",
                    organizationIdentifier.getSystem(), organizationIdentifier.getValue(), e);
            throw new RuntimeException("Error finding endpoint", e);
        }
    }

    private Organization findOrganizationByIdentifier(Identifier identifier) {
        try {
            String identifierValue = identifier.getSystem() + "|" + identifier.getValue();
            logger.info("Searching for Organization with identifier: {}", identifierValue);

            IGenericClient client = fhirContext.newRestfulGenericClient(config.getLocalFhirEndpoint());

            Bundle bundle = client.search()
                    .forResource(Organization.class)
                    .where(Organization.IDENTIFIER.exactly().systemAndIdentifier(
                            identifier.getSystem(), identifier.getValue()))
                    .returnBundle(Bundle.class)
                    .execute();

            if (!bundle.hasEntry()) {
                logger.warn("No Organization found for identifier {}", identifierValue);
                return null;
            }

            return (Organization) bundle.getEntryFirstRep().getResource();

        } catch (Exception e) {
            logger.error("Error searching for Organization by identifier", e);
            return null;
        }
    }

    private Endpoint findEndpointByOrganizationAndPayloadType(
            Organization organization,
            CodeableConcept payloadType,
            CodeableConcept connectionType) {

        // Get Endpoint references from the Organization
        List<Reference> endpointReferences = organization.getEndpoint();
        if (endpointReferences.isEmpty()) {
            logger.debug("Organization {} has no Endpoint references", organization.getId());
            return null;
        }

        // Search for Endpoints referenced by the Organization
        for (Reference endpointRef : endpointReferences) {
            Endpoint endpoint = getEndpointById(endpointRef.getReference());
            if (endpoint == null) {
                continue;
            }

            // Check if the endpoint has the required payload type
            if (!hasMatchingPayloadType(endpoint, payloadType)) {
                continue;
            }

            // Check if the endpoint has the required connection type (if specified)
            if (connectionType != null && !hasMatchingConnectionType(endpoint, connectionType)) {
                continue;
            }

            return endpoint;
        }

        return null;
    }

    private Endpoint getEndpointById(String reference) {
        try {
            // Extract the ID from the reference (e.g., "Endpoint/123" -> "123")
            String id = reference;
            if (reference.contains("/")) {
                String[] parts = reference.split("/");
                id = parts[parts.length - 1];
            }

            IGenericClient client = fhirContext.newRestfulGenericClient(config.getLocalFhirEndpoint());

            return client.read()
                    .resource(Endpoint.class)
                    .withId(id)
                    .execute();

        } catch (Exception e) {
            logger.error("Error retrieving Endpoint {}", reference, e);
            return null;
        }
    }

    private boolean hasMatchingPayloadType(Endpoint endpoint, CodeableConcept payloadType) {
        if (!endpoint.hasPayloadType()) {
            return false;
        }

        Coding targetCoding = payloadType.getCodingFirstRep();
        if (targetCoding == null) {
            return false;
        }

        // Check if any of the endpoint's payload types match the target
        for (CodeableConcept pt : endpoint.getPayloadType()) {
            for (Coding coding : pt.getCoding()) {
                if (coding.getSystem().equals(targetCoding.getSystem()) &&
                        coding.getCode().equals(targetCoding.getCode())) {
                    return true;
                }
            }
        }

        return false;
    }

    private boolean hasMatchingConnectionType(Endpoint endpoint, CodeableConcept connectionType) {
        if (!endpoint.hasConnectionType()) {
            return false;
        }

        Coding targetCoding = connectionType.getCodingFirstRep();
        if (targetCoding == null) {
            return false;
        }

        // Note: Endpoint.connectionType is a Coding, not a CodeableConcept
        Coding endpointConnectionType = endpoint.getConnectionType();
        return endpointConnectionType.getSystem().equals(targetCoding.getSystem()) &&
                endpointConnectionType.getCode().equals(targetCoding.getCode());
    }
}
