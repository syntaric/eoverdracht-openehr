package nl.syntaric.eoverdracht.interceptor;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/**
 * Configuration properties for eOverdracht interceptor.
 */
@Configuration
@ConfigurationProperties(prefix = "eoverdracht")
public class EOverdrachtConfig {

    /**
     * The OpenFHIR endpoint URL for converting between OpenEHR and FHIR.
     */
    private String openFhirEndpoint;

    /**
     * The local FHIR server endpoint URL.
     */
    private String localFhirEndpoint;

    /**
     * The OpenEHR CDR endpoint URL.
     */
    private String openEhrEndpoint;

    /**
     * FHIRPath criteria for identifying eOverdracht tasks.
     */
    private String fhirPathCriteria = "Task.code.coding.where(system='http://fhir.nl/fhir/NamingSystem/TaskCode').code='pull-notification'";

    public String getOpenFhirEndpoint() {
        return openFhirEndpoint;
    }

    public void setOpenFhirEndpoint(String openFhirEndpoint) {
        this.openFhirEndpoint = openFhirEndpoint;
    }

    public String getLocalFhirEndpoint() {
        return localFhirEndpoint;
    }

    public void setLocalFhirEndpoint(String localFhirEndpoint) {
        this.localFhirEndpoint = localFhirEndpoint;
    }

    public String getOpenEhrEndpoint() {
        return openEhrEndpoint;
    }

    public void setOpenEhrEndpoint(String openEhrEndpoint) {
        this.openEhrEndpoint = openEhrEndpoint;
    }

    public String getFhirPathCriteria() {
        return fhirPathCriteria;
    }

    public void setFhirPathCriteria(String fhirPathCriteria) {
        this.fhirPathCriteria = fhirPathCriteria;
    }
}
