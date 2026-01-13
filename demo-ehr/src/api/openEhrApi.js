// openEHR API client for EHRbase
import { config } from '../config';

export const openEhrApi = {
    /**
     * Execute an AQL query
     * @param {string} aql - AQL query string
     * @returns {Promise<Object>} Query result
     */
    async executeAQL(aql) {
        try {
            const response = await fetch(`${config.openEhrBaseURL}/ehrbase/rest/openehr/v1/query/aql`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                },
                body: JSON.stringify({ q: aql }),
            });

            if (!response.ok) {
                const text = await response.text();
                throw new Error(`AQL query failed: ${response.status} ${response.statusText} - ${text}`);
            }

            return await response.json();
        } catch (error) {
            console.error('Error executing AQL query:', error);
            throw error;
        }
    },

    /**
     * Get compositions for a patient by EHR ID
     * @param {string} ehrId - EHR identifier
     * @returns {Promise<Array>} Array of composition summaries
     */
    async getCompositionsByEhrId(ehrId) {
        const aql = `
            SELECT
                c/uid/value as composition_uid,
                c/name/value as composition_name,
                c/archetype_details/template_id/value as template_id,
                c/context/start_time/value as composition_time,
                c/composer/name as composer_name
            FROM EHR e[ehr_id/value='${ehrId}']
            CONTAINS COMPOSITION c
            ORDER BY c/context/start_time/value DESC
        `;

        try {
            const result = await this.executeAQL(aql);
            return this.formatCompositionResults(result);
        } catch (error) {
            console.error('Error fetching compositions by EHR ID:', error);
            throw error;
        }
    },

    /**
     * Get compositions for a patient by subject ID (external reference)
     * @param {string} subjectId - Patient identifier (e.g., FHIR Patient ID)
     * @returns {Promise<Array>} Array of composition summaries
     */
    async getCompositionsBySubjectId(subjectId) {
        const aql = `
            SELECT
                c/uid/value as composition_uid,
                c/name/value as composition_name,
                c/archetype_details/template_id/value as template_id,
                c/context/start_time/value as composition_time,
                c/composer/name as composer_name
            FROM EHR e
            CONTAINS COMPOSITION c
            WHERE e/ehr_status/subject/external_ref/id/value = '${subjectId}'
            ORDER BY c/context/start_time/value DESC
        `;

        try {
            const result = await this.executeAQL(aql);
            return this.formatCompositionResults(result);
        } catch (error) {
            console.error('Error fetching compositions by subject ID:', error);
            throw error;
        }
    },

    /**
     * Get all compositions (for testing when patient linking is not yet established)
     * @param {number} limit - Maximum number of compositions to return
     * @returns {Promise<Array>} Array of composition summaries
     */
    async getAllCompositions(limit = 50) {
        const aql = `
            SELECT
                c/uid/value as composition_uid,
                c/name/value as composition_name,
                c/archetype_details/template_id/value as template_id,
                c/context/start_time/value as composition_time,
                c/composer/name as composer_name
            FROM COMPOSITION c
            ORDER BY c/context/start_time/value DESC
            LIMIT ${limit}
        `;

        try {
            const result = await this.executeAQL(aql);
            return this.formatCompositionResults(result);
        } catch (error) {
            console.error('Error fetching all compositions:', error);
            throw error;
        }
    },

    /**
     * Format AQL query results into composition summaries
     * @param {Object} result - AQL query result
     * @returns {Array} Array of formatted composition objects
     */
    formatCompositionResults(result) {
        if (!result || !result.rows) {
            return [];
        }

        return result.rows.map(row => {
            // EHRbase AQL results use column indices
            // columns: [composition_uid, composition_name, template_id, composition_time, composer_name]
            return {
                uid: row[0] || 'unknown',
                name: row[1] || 'Untitled Composition',
                templateId: row[2] || 'unknown',
                time: row[3] ? new Date(row[3]) : null,
                composer: row[4] || 'Unknown',
            };
        });
    },

    /**
     * Get a specific composition by UID
     * @param {string} compositionUid - Composition UID
     * @param {string} ehrId - EHR identifier
     * @returns {Promise<Object>} Full composition object
     */
    async getComposition(ehrId, compositionUid) {
        try {
            // URL encode the composition UID to handle special characters like ::
            const encodedCompositionUid = encodeURIComponent(compositionUid);

            const response = await fetch(
                `${config.openEhrBaseURL}/ehrbase/rest/openehr/v1/ehr/${ehrId}/composition/${encodedCompositionUid}`,
                {
                    method: 'GET',
                    headers: {
                        'Accept': 'application/json',
                    },
                }
            );

            if (!response.ok) {
                const text = await response.text();
                throw new Error(`Failed to fetch composition: ${response.status} ${response.statusText} - ${text}`);
            }

            return await response.json();
        } catch (error) {
            console.error('Error fetching composition:', error);
            throw error;
        }
    },

    /**
     * Format a date for display
     * @param {Date} date - Date object
     * @returns {string} Formatted date string
     */
    formatDate(date) {
        if (!date) return '-';
        try {
            return new Date(date).toLocaleString('nl-NL', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
            });
        } catch {
            return String(date);
        }
    },

    /**
     * Get a friendly name for a template ID
     * @param {string} templateId - Template identifier
     * @returns {string} Human-readable template name
     */
    getTemplateName(templateId) {
        // Map common template IDs to friendly names
        const templateNames = {
            'IDCR - Adverse Reaction List.v1': 'Adverse Reactions',
            'IDCR - Problem List.v1': 'Problem List',
            'IDCR - Medication Statement List.v0': 'Medications',
            'IDCR - Laboratory Test Report.v0': 'Lab Results',
            'IDCR - Vital Signs Encounter.v1': 'Vital Signs',
            'ACP-DUTCH-2020': 'Individueel zorgplan palliatieve zorg',
        };

        return templateNames[templateId] || templateId;
    },

    /**
     * Extract meaningful data from composition content
     * @param {Object} composition - Full composition object
     * @returns {Object} Extracted data sections
     */
    extractCompositionData(composition) {
        if (!composition || !composition.content) {
            return { sections: [] };
        }

        const sections = composition.content.map(section => {
            const sectionData = {
                name: section.name?.value || 'Untitled Section',
                items: []
            };

            if (section.items && Array.isArray(section.items)) {
                section.items.forEach(item => {
                    const itemData = this.extractItemData(item);
                    if (itemData) {
                        sectionData.items.push(itemData);
                    }
                });
            }

            return sectionData;
        }).filter(section => section.items.length > 0);

        return { sections };
    },

    /**
     * Extract data from an item (EVALUATION, OBSERVATION, etc.)
     * @param {Object} item - Composition item
     * @returns {Object|null} Extracted item data
     */
    extractItemData(item) {
        if (!item || !item.data) return null;

        const itemData = {
            type: item._type,
            name: item.name?.value || 'Untitled',
            fields: []
        };

        if (item.data.items && Array.isArray(item.data.items)) {
            item.data.items.forEach(element => {
                const field = this.extractElementData(element);
                if (field) {
                    itemData.fields.push(field);
                }
            });
        }

        return itemData.fields.length > 0 ? itemData : null;
    },

    /**
     * Extract data from an element or cluster
     * @param {Object} element - Data element
     * @returns {Object|null} Extracted element data
     */
    extractElementData(element) {
        if (!element) return null;

        const name = element.name?.value;

        if (element._type === 'ELEMENT' && element.value) {
            const value = this.extractValue(element.value);
            if (value && name) {
                return { name, value, type: 'field' };
            }
        }

        if (element._type === 'CLUSTER' && element.items) {
            const subFields = [];
            element.items.forEach(subElement => {
                const subField = this.extractElementData(subElement);
                if (subField) {
                    subFields.push(subField);
                }
            });
            if (subFields.length > 0 && name) {
                return { name, value: subFields, type: 'cluster' };
            }
        }

        return null;
    },

    /**
     * Extract value from different DV types
     * @param {Object} dvValue - DV_* value object
     * @returns {string|null} Extracted value
     */
    extractValue(dvValue) {
        if (!dvValue) return null;

        switch (dvValue._type) {
            case 'DV_TEXT':
            case 'DV_CODED_TEXT':
                return dvValue.value;
            case 'DV_DATE_TIME':
            case 'DV_DATE':
            case 'DV_TIME':
                return dvValue.value;
            case 'DV_BOOLEAN':
                return dvValue.value ? 'Yes' : 'No';
            case 'DV_QUANTITY':
                return `${dvValue.magnitude} ${dvValue.units || ''}`.trim();
            case 'DV_COUNT':
                return String(dvValue.magnitude);
            case 'DV_ORDINAL':
                return dvValue.symbol?.value || String(dvValue.value);
            case 'DV_PROPORTION':
                return `${dvValue.numerator}/${dvValue.denominator}`;
            default:
                return dvValue.value || null;
        }
    },
};
