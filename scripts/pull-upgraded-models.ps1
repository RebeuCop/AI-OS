# Telecharge/installe les modeles Ollama references par la table de routage
# scripts/../src/conversation-director.mjs (le "Directeur" qui choisit le
# modele selon la tache). Idempotent : "ollama pull" ne retelecharge rien si
# le modele est deja present, donc relancer ce script sans risque a tout
# moment pour rattraper un modele manquant.
#
# Avant de lancer : verifier l'espace disque disponible. Ces cinq modeles
# representent environ 95-100 Go au total (quantification Q4). Verifiez avec
# `ollama list` ce qui est deja installe si vous voulez etre selectif.
$ErrorActionPreference = 'Stop'
$models = @(
  'gemma3:27b-it-q4_K_M',                       # Conversation doctorale + redaction (nouveau)
  'qwen3:30b-a3b-q4_K_M',                        # Raisonnement/critique, repli du mode critique (nouveau)
  'mistral-small3.2:24b-instruct-2506-q4_K_M',   # Deja reference (grounded/writing/critique/explanation)
  'nemotron-3.5-lightning:30b-a3b-q4_K_M',       # Deja reference (critique) - a confirmer deja installe ou non
  'command-r:35b-08-2024-q4_K_M'                 # Deja reference (grounded)
)
foreach ($model in $models) {
  Write-Host "--- $model ---"
  & ollama pull $model
  if ($LASTEXITCODE -ne 0) {
    Write-Warning "Echec du telechargement de $model (code $LASTEXITCODE) - verifiez le nom exact du tag sur https://ollama.com/library et l'espace disque disponible."
  }
}
Write-Host ""
Write-Host "Termine. Verification : "
& ollama list
