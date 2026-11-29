-- QyzHub bootstrap
-- Este arquivo fica publico no raw do GitHub. Ele NAO contem o script original.
-- O script original vive no banco do painel e so e entregue por
-- POST /api/loader/validate depois que a key e validada.
--
-- Snippet de entrada:
--   loadstring(game:HttpGet("https://qyzhub.vercel.app/qyzhub.luau"))()

local CONFIG = {
    api = "https://qyzhub.vercel.app/api/loader/validate",
    message = "QyzHub disponivel a todo Roblox",
    key_file = "qyzhub.key",
    title = "QyzHub",
    Logo = { Imagem = "rbxassetid://119118104035779" },
    accent = Color3.fromRGB(255, 255, 255),
    background = Color3.fromRGB(6, 6, 6),
    surface = Color3.fromRGB(13, 13, 13),
}

local Players = game:GetService("Players")
local HttpService = game:GetService("HttpService")
local TweenService = game:GetService("TweenService")
local LocalPlayer = Players.LocalPlayer

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

local function decodeBase64(data)
    data = string.gsub(data, "[^" .. B64 .. "=]", "")
    return (data:gsub(".", function(x)
        if x == "=" then
            return ""
        end
        local bits, index = "", B64:find(x, 1, true) - 1
        for i = 6, 1, -1 do
            bits = bits .. (index % 2 ^ i - index % 2 ^ (i - 1) > 0 and "1" or "0")
        end
        return bits
    end):gsub("%d%d%d?%d?%d?%d?%d?%d?", function(bits)
        if #bits < 8 then
            return ""
        end
        local byte = 0
        for i = 1, 8 do
            byte = byte + (bits:sub(i, i) == "1" and 2 ^ (8 - i) or 0)
        end
        return string.char(byte)
    end))
end

local function post(url, body)
    local headers = { ["Content-Type"] = "application/json" }
    if syn and syn.request then
        return syn.request({ Url = url, Method = "POST", Body = body, Headers = headers })
    elseif request then
        return request({ Url = url, Method = "POST", Body = body, Headers = headers })
    elseif http_request then
        return http_request({ Url = url, Method = "POST", Body = body, Headers = headers })
    elseif http and http.request then
        return http.request({ Url = url, Method = "POST", Body = body, Headers = headers })
    end
    return HttpService:PostAsync(url, body, Enum.HttpContentType.ApplicationJson)
end

local function readStoredKey()
    if not (writefile and readfile and isfile) then
        return nil
    end
    if isfile(CONFIG.key_file) then
        local ok, value = pcall(readfile, CONFIG.key_file)
        if ok and type(value) == "string" and value ~= "" then
            return value
        end
    end
    return nil
end

local function storeKey(key)
    if not (writefile and isfolder) then
        return
    end
    pcall(writefile, CONFIG.key_file, key)
end

local function validate(key, identity)
    local body = HttpService:JSONEncode({ key = key, identity = tostring(identity) })
    local ok, response = pcall(post, CONFIG.api, body)
    if not ok or not response then
        return nil, "Nao foi possivel contatar a API de keys."
    end

    local raw = response.Body or response.body
    if type(raw) ~= "string" or raw == "" then
        return nil, "Resposta vazia da API."
    end

    local decoded
    local parseOk = pcall(function()
        decoded = HttpService:JSONDecode(raw)
    end)
    if not parseOk or type(decoded) ~= "table" then
        return nil, "Resposta invalida da API."
    end
    if not decoded.ok then
        return nil, decoded.message or "Key invalida ou expirada."
    end
    if decoded.encoding ~= "base64" or type(decoded.script) ~= "string" then
        return nil, "Formato de script invalido."
    end
    return decoded
end

local function runPayload(decoded)
    local source = decodeBase64(decoded.script)
    local chunk, err = loadstring(source)
    if not chunk then
        return false, "Falha ao carregar versao " .. tostring(decoded.version) .. ": " .. tostring(err)
    end
    local ok, runErr = pcall(chunk)
    if not ok then
        return false, "Erro ao executar: " .. tostring(runErr)
    end
    return true
end

local function makeGui()
    local existing = LocalPlayer:FindFirstChild("QyzHubKeyGui")
    if existing then
        existing:Destroy()
    end

    local gui = Instance.new("ScreenGui")
    gui.Name = "QyzHubKeyGui"
    gui.ResetOnSpawn = false
    gui.IgnoreGuiInset = true
    gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
    gui.Parent = LocalPlayer:WaitForChild("PlayerGui")

    local card = Instance.new("Frame")
    card.Size = UDim2.fromOffset(460, 300)
    card.Position = UDim2.fromScale(0.5, 0.5)
    card.AnchorPoint = Vector2.new(0.5, 0.5)
    card.BackgroundColor3 = CONFIG.background
    card.BorderSizePixel = 0
    card.Parent = gui

    local corner = Instance.new("UICorner")
    corner.CornerRadius = UDim.new(0, 14)
    corner.Parent = card

    local stroke = Instance.new("UIStroke")
    stroke.Color = Color3.fromRGB(28, 28, 28)
    stroke.Thickness = 1
    stroke.Parent = card

    local logo = Instance.new("ImageLabel")
    logo.Name = "Logo"
    logo.Size = UDim2.fromOffset(64, 64)
    logo.Position = UDim2.fromOffset(24, 24)
    logo.BackgroundTransparency = 1
    logo.Image = CONFIG.Logo.Imagem
    logo.ImageColor3 = Color3.fromRGB(255, 255, 255)
    logo.ScaleType = Enum.ScaleType.Fit
    logo.Parent = card

    local logoCorner = Instance.new("UICorner")
    logoCorner.CornerRadius = UDim.new(0, 12)
    logoCorner.Parent = logo

    local title = Instance.new("TextLabel")
    title.Size = UDim2.new(1, -112, 0, 40)
    title.Position = UDim2.fromOffset(104, 26)
    title.BackgroundTransparency = 1
    title.Font = Enum.Font.GothamBold
    title.TextSize = 26
    title.TextColor3 = CONFIG.accent
    title.TextXAlignment = Enum.TextXAlignment.Left
    title.Text = CONFIG.title
    title.Parent = card

    local subtitle = Instance.new("TextLabel")
    subtitle.Size = UDim2.new(1, -112, 0, 24)
    subtitle.Position = UDim2.fromOffset(104, 70)
    subtitle.BackgroundTransparency = 1
    subtitle.Font = Enum.Font.Gotham
    subtitle.TextSize = 16
    subtitle.TextColor3 = Color3.fromRGB(130, 130, 130)
    subtitle.TextXAlignment = Enum.TextXAlignment.Left
    subtitle.Text = "Insira sua key para continuar"
    subtitle.Parent = card

    local inputFrame = Instance.new("Frame")
    inputFrame.Size = UDim2.new(1, -48, 0, 50)
    inputFrame.Position = UDim2.fromOffset(24, 112)
    inputFrame.BackgroundColor3 = CONFIG.surface
    inputFrame.BorderSizePixel = 0
    inputFrame.Parent = card

    local inputCorner = Instance.new("UICorner")
    inputCorner.CornerRadius = UDim.new(0, 10)
    inputCorner.Parent = inputFrame

    local input = Instance.new("TextBox")
    input.Size = UDim2.new(1, -24, 1, 0)
    input.Position = UDim2.fromOffset(12, 0)
    input.BackgroundTransparency = 1
    input.Font = Enum.Font.Gotham
    input.TextSize = 17
    input.TextColor3 = CONFIG.accent
    input.PlaceholderText = "QYZHUB-XXXX-XXXX-XXXX"
    input.PlaceholderColor3 = Color3.fromRGB(90, 90, 90)
    input.TextXAlignment = Enum.TextXAlignment.Left
    input.ClearTextOnFocus = false
    input.Text = ""
    input.Parent = inputFrame

    local button = Instance.new("TextButton")
    button.Size = UDim2.new(1, -48, 0, 50)
    button.Position = UDim2.fromOffset(24, 178)
    button.BackgroundColor3 = CONFIG.accent
    button.BorderSizePixel = 0
    button.AutoButtonColor = false
    button.Font = Enum.Font.GothamBold
    button.TextSize = 17
    button.TextColor3 = CONFIG.background
    button.Text = "Ativar"
    button.Parent = card

    local buttonCorner = Instance.new("UICorner")
    buttonCorner.CornerRadius = UDim.new(0, 10)
    buttonCorner.Parent = button

    local status = Instance.new("TextLabel")
    status.Size = UDim2.new(1, -48, 0, 26)
    status.Position = UDim2.fromOffset(24, 246)
    status.BackgroundTransparency = 1
    status.Font = Enum.Font.Gotham
    status.TextSize = 15
    status.TextColor3 = Color3.fromRGB(120, 120, 120)
    status.TextXAlignment = Enum.TextXAlignment.Left
    status.Text = ""
    status.Parent = card

    card.BackgroundTransparency = 1
    TweenService:Create(card, TweenInfo.new(0.35, Enum.EasingStyle.Quad), {
        BackgroundTransparency = 0,
    }):Play()

    return gui, input, button, status
end

local function fail(message)
    warn(CONFIG.message .. " | " .. tostring(message))
end

local function attempt(key, silent)
    local identity = LocalPlayer and LocalPlayer.UserId or 0
    local decoded, err = validate(key, identity)
    if not decoded then
        if not silent then
            fail(err)
        end
        return false, err
    end
    local ok, runErr = runPayload(decoded)
    if not ok then
        fail(runErr)
        return false, runErr
    end
    storeKey(key)
    print(CONFIG.message .. " [versao " .. tostring(decoded.version) .. "]")
    return true
end

local stored = readStoredKey()
if stored then
    local ok = attempt(stored, true)
    if ok then
        return
    end
end

local gui, input, button, status = makeGui()
local busy = false

button.MouseButton1Click:Connect(function()
    if busy then
        return
    end
    local key = tostring(input.Text or ""):gsub("%s+", "")
    if key == "" then
        status.Text = "Digite uma key."
        status.TextColor3 = Color3.fromRGB(200, 90, 90)
        return
    end

    busy = true
    button.Text = "Validando..."
    status.Text = "Contatando servidor..."
    status.TextColor3 = Color3.fromRGB(120, 120, 120)

    local ok = attempt(key, false)
    busy = false
    button.Text = "Ativar"

    if ok then
        status.Text = "Ativado."
        status.TextColor3 = Color3.fromRGB(120, 200, 140)
        task.wait(0.4)
        gui:Destroy()
    else
        status.Text = "Key recusada."
        status.TextColor3 = Color3.fromRGB(200, 90, 90)
    end
end)

input.FocusLost:Connect(function(enterPressed)
    if enterPressed then
        button:Fire("MouseButton1Click")
    end
end)
