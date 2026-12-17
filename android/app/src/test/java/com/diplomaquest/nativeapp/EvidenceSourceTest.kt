package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Test

class EvidenceSourceTest {
    @Test
    fun aPdfIsAPortalExport() {
        assertEquals(EvidenceSource.PORTAL_EXPORT, EvidenceSource.forMimeType("application/pdf"))
        assertEquals(EvidenceSource.PORTAL_EXPORT, EvidenceSource.forMimeType("APPLICATION/PDF"))
    }

    @Test
    fun anImageIsAPortalScreenshot() {
        assertEquals(EvidenceSource.PORTAL_SCREENSHOT, EvidenceSource.forMimeType("image/png"))
        assertEquals(EvidenceSource.PORTAL_SCREENSHOT, EvidenceSource.forMimeType("image/jpeg"))
    }

    @Test
    fun anythingElseIsManual() {
        assertEquals(EvidenceSource.MANUAL, EvidenceSource.forMimeType(null))
        assertEquals(EvidenceSource.MANUAL, EvidenceSource.forMimeType(""))
        assertEquals(EvidenceSource.MANUAL, EvidenceSource.forMimeType("text/plain"))
    }
}
