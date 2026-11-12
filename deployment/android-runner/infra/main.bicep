targetScope = 'resourceGroup'

@description('Region for the runner VM.')
param location string = resourceGroup().location

@description('VM size. Must be a series whose Azure feature table lists Nested Virtualization as Supported.')
param vmSize string = 'Standard_F4s_v2'

@description('Admin user for the runner VM.')
param adminUsername string = 'dqadmin'

@description('SSH public key for the admin user.')
@secure()
param adminPublicKey string

@description('Source address prefix allowed to reach SSH, e.g. 203.0.113.10/32.')
param sshSourceAddressPrefix string

@description('Prefix for every resource name created here.')
param namePrefix string = 'dq-android'

@description('Use a Spot VM, which draws on the low-priority core quota instead of regional cores.')
param spot string = 'false'

var isSpot = toLower(spot) == 'true'

var vnetName = '${namePrefix}-vnet'
var subnetName = '${namePrefix}-subnet'
var nsgName = '${namePrefix}-nsg'
var publicIpName = '${namePrefix}-ip'
var nicName = '${namePrefix}-nic'
var vmName = '${namePrefix}-01'
var vnetAddressPrefix = '10.42.0.0/16'
var subnetAddressPrefix = '10.42.1.0/24'

resource nsg 'Microsoft.Network/networkSecurityGroups@2024-05-01' = {
  name: nsgName
  location: location
  properties: {
    securityRules: [
      {
        name: 'AllowSshFromOperator'
        properties: {
          priority: 100
          direction: 'Inbound'
          access: 'Allow'
          protocol: 'Tcp'
          sourceAddressPrefix: sshSourceAddressPrefix
          sourcePortRange: '*'
          destinationAddressPrefix: '*'
          destinationPortRange: '22'
        }
      }
      {
        name: 'DenyOtherInbound'
        properties: {
          priority: 4096
          direction: 'Inbound'
          access: 'Deny'
          protocol: '*'
          sourceAddressPrefix: '*'
          sourcePortRange: '*'
          destinationAddressPrefix: '*'
          destinationPortRange: '*'
        }
      }
    ]
  }
}

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: vnetName
  location: location
  properties: {
    addressSpace: {
      addressPrefixes: [
        vnetAddressPrefix
      ]
    }
    subnets: [
      {
        name: subnetName
        properties: {
          addressPrefix: subnetAddressPrefix
          networkSecurityGroup: {
            id: nsg.id
          }
        }
      }
    ]
  }
}

resource publicIp 'Microsoft.Network/publicIPAddresses@2024-05-01' = {
  name: publicIpName
  location: location
  sku: {
    name: 'Standard'
  }
  properties: {
    publicIPAllocationMethod: 'Static'
    idleTimeoutInMinutes: 4
  }
}

resource nic 'Microsoft.Network/networkInterfaces@2024-05-01' = {
  name: nicName
  location: location
  properties: {
    ipConfigurations: [
      {
        name: 'ipconfig1'
        properties: {
          privateIPAllocationMethod: 'Dynamic'
          subnet: {
            id: resourceId('Microsoft.Network/virtualNetworks/subnets', vnetName, subnetName)
          }
          publicIPAddress: {
            id: publicIp.id
          }
        }
      }
    ]
  }
  dependsOn: [
    vnet
  ]
}

resource vm 'Microsoft.Compute/virtualMachines@2024-07-01' = {
  name: vmName
  location: location
  tags: {
    purpose: 'android-emulator-runner'
    project: 'diploma-quest'
  }
  properties: {
    hardwareProfile: {
      vmSize: vmSize
    }
    priority: isSpot ? 'Spot' : 'Regular'
    evictionPolicy: isSpot ? 'Deallocate' : null
    billingProfile: isSpot ? {
      maxPrice: -1
    } : null
    // No securityProfile: Trusted Launch requires a Gen2 image and removes nested
    // virtualization, and setting securityType 'Standard' explicitly needs the
    // Microsoft.Compute/UseStandardSecurityType feature. The Gen1 image defaults
    // to Standard, which is what nested virtualization needs.
    osProfile: {
      computerName: vmName
      customData: base64(loadTextContent('provision-host.sh'))
      adminUsername: adminUsername
      linuxConfiguration: {
        disablePasswordAuthentication: true
        ssh: {
          publicKeys: [
            {
              path: '/home/${adminUsername}/.ssh/authorized_keys'
              keyData: adminPublicKey
            }
          ]
        }
      }
    }
    storageProfile: {
      imageReference: {
        publisher: 'Canonical'
        offer: 'ubuntu-24_04-lts'
        sku: 'server'
        version: 'latest'
      }
      osDisk: {
        createOption: 'FromImage'
        diskSizeGB: 64
        deleteOption: 'Delete'
        managedDisk: {
          storageAccountType: 'StandardSSD_LRS'
        }
      }
    }
    networkProfile: {
      networkInterfaces: [
        {
          id: nic.id
          properties: {
            deleteOption: 'Delete'
          }
        }
      ]
    }
  }
}

output vmName string = vm.name
output publicIpAddress string = publicIp.properties.ipAddress
output vmSize string = vmSize
output location string = location
