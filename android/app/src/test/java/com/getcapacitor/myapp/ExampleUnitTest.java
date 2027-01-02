package com.getcapacitor.myapp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;

import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import game.talentscout.app.TalentScoutNativePlugin;
import java.lang.reflect.Method;
import org.junit.Test;

public class ExampleUnitTest {
    @Test
    public void exposesSaveOperationsAsPromisesToTheWebClient() throws NoSuchMethodException {
        // These names form the public Capacitor contract consumed by nativeSaveMirror.ts.
        Class<?> plugin = TalentScoutNativePlugin.class;
        CapacitorPlugin registration = plugin.getAnnotation(CapacitorPlugin.class);
        assertNotNull(registration);
        assertEquals("TalentScoutNative", registration.name());

        for (String action : new String[] {"readPlatformCloudSave", "writePlatformCloudSave", "deletePlatformCloudSave"}) {
            Method method = plugin.getMethod(action, PluginCall.class);
            PluginMethod exported = method.getAnnotation(PluginMethod.class);
            assertNotNull(action, exported);
            assertEquals(action, PluginMethod.RETURN_PROMISE, exported.returnType());
        }
    }
}
