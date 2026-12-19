<#import "template.ftl" as layout>
<#assign passwordOnly = actionUri?has_content && !skipLink?? && requiredActions?? && requiredActions?size == 1 && requiredActions?seq_contains("UPDATE_PASSWORD")>
<#assign accountUpdated = !actionUri?has_content && !requiredActions?has_content && ((messageHeader!"") == "accountUpdatedTitle" || (message.summary!"") == msg("accountUpdatedMessage"))>
<@layout.registrationLayout displayMessage=false; section>
    <#if section == "header">
        <#if messageHeader??>${kcSanitize(msg(messageHeader))?no_esc}<#else>${message.summary}</#if>
    <#elseif section == "form">
        <div id="kc-info-message"<#if accountUpdated> data-account-updated</#if>>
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
        <#if accountUpdated || pageRedirectUri?has_content>
            <script defer src="${url.resourcesPath}/js/continue-password-reset.js"></script>
        </#if>
    </#if>
</@layout.registrationLayout>
