using UnrealBuildTool;
public class KijishiroLab : ModuleRules
{
    public KijishiroLab(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "InputCore", "HairStrandsCore" });
        PrivateDependencyModuleNames.AddRange(new[] { "RenderCore", "RHI", "Json" });
    }
}
