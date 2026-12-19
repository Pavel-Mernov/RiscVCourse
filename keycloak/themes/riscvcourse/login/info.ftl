<#import "template.ftl" as layout>
<#assign passwordOnly = actionUri?has_content && !skipLink?? && requiredActions?? && requiredActions?size == 1 && requiredActions?seq_contains("UPDATE_PASSWORD")>
<@layout.registrationLayout displayMessage=false; section>
    <#if section == "header">
        <#if messageHeader??>${kcSanitize(msg(messageHeader))?no_esc}<#else>${message.summary}</#if>
    <#elseif section == "form">
        <div id="kc-info-message">
            <p class="instruction">${message.summary}</p>
            <#if requiredActions?has_content>
                <ul>
                    <#list requiredActions as action>
                        <li>${msg("requiredAction." + action)}</li>
                    </#list>
                </ul>
            </#if>
            <#if !skipLink??>
                <#if pageRedirectUri?has_content>
                    <p><a id="backToApplication" href="${pageRedirectUri}">${msg("backToApplication")}</a></p>
                    <script defer src="${url.resourcesPath}/js/continue-password-reset.js"></script>
                <#elseif actionUri?has_content>
                    <p><a id="proceedWithAction" href="${actionUri}">${msg("proceedWithAction")}</a></p>
                    <#if passwordOnly>
                        <script defer src="${url.resourcesPath}/js/continue-password-reset.js"></script>
                    </#if>
                <#elseif (client.baseUrl)?has_content>
                    <p><a href="${client.baseUrl}">${msg("backToApplication")}</a></p>
                </#if>
            </#if>
        </div>
    </#if>
</@layout.registrationLayout>
