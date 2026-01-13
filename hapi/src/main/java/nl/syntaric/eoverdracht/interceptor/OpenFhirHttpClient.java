package nl.syntaric.eoverdracht.interceptor;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

/**
 * HTTP client for communicating with OpenFHIR service.
 * Handles conversion between OpenEHR compositions and FHIR Bundles.
 */
@Component
public class OpenFhirHttpClient {

    private static final Logger logger = LoggerFactory.getLogger(OpenFhirHttpClient.class);

    private final HttpClient httpClient;

    @Autowired
    private EOverdrachtConfig config;

    public OpenFhirHttpClient() {
        this.httpClient = HttpClient.newHttpClient();
    }

    /**
     * Converts a FHIR resource to OpenEHR composition.
     *
     * @param fhirResource The FHIR resource as JSON string
     * @return The OpenEHR composition as JSON string
     * @throws Exception if the conversion fails
     */
    public String toOpenEhr(String fhirResource) throws Exception {
        try {
            String url = config.getOpenFhirEndpoint() + "/openfhir/toopenehr";
            logger.debug("Converting FHIR to OpenEHR at {}", url);

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(fhirResource))
                    .build();

            HttpResponse<String> response = httpClient.send(request,
                    HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                logger.error("Failed to convert FHIR to OpenEHR. Status: {}, Response: {}",
                        response.statusCode(), response.body());
                throw new RuntimeException("Failed to convert FHIR to OpenEHR: HTTP " + response.statusCode());
            }

            return response.body();

        } catch (Exception e) {
            logger.error("Exception converting FHIR to OpenEHR", e);
            throw e;
        }
    }

    /**
     * Converts an OpenEHR composition to FHIR Bundle.
     *
     * @param openEhrComposition The OpenEHR composition as JSON string
     * @return The FHIR Bundle as JSON string
     * @throws Exception if the conversion fails
     */
    public String toFhir(String openEhrComposition) throws Exception {
        try {
            String url = config.getOpenFhirEndpoint() + "/openfhir/tofhir";
            logger.debug("Converting OpenEHR to FHIR at {}", url);

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(openEhrComposition))
                    .build();

            HttpResponse<String> response = httpClient.send(request,
                    HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                logger.error("Failed to convert OpenEHR to FHIR. Status: {}, Response: {}",
                        response.statusCode(), response.body());
                throw new RuntimeException("Failed to convert OpenEHR to FHIR: HTTP " + response.statusCode());
            }

            return response.body();

        } catch (Exception e) {
            logger.error("Exception converting OpenEHR to FHIR", e);
            throw e;
        }
    }
}
