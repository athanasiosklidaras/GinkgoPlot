'''
This module contains the functions that will be used for the photon transfer 
calculations.

This module includes the following:
    validateFlux
    calculateRN
    calculateGain
    showSignalVariance
    calculateLinearity
    showLinearity
    
Created On: Long Ago
Created By: Paul Corlies

Last Edited On: January 8th, 2019
Last Edited By: Paul Corlies

Updates:
    
    - January 8th, 2019 - commented code. Removed using reduced data from 
    calculating read noise.
'''

import numpy as np
from PIL import Image
import os
from calgorithms.general import create_pixel_maps,linear_wls_fit,linear_ols_fit
from itertools import combinations

def validateFlux(data=None,files=None,size='full'):
    '''
    This function loads two flux frames taken at a pre-determined integration
    time and flux level to see if the pre-calculated values need to be adjusted.
    N.B. The comparison values for the expected number of DNs have been hard
    coded below.  Adjust accordingly.  Two options can be provided, either a 
    data product from the parser, or a list of file names.
    
    Inputs:
        
        data - data parser product of the desired frames.  Should could only three
        files of data - 1 bias frame and 2 flux frames
        
        files - list of *full path* file names.  Should only contain three files - 
        1 bias frame and 2 flux frames.
        
        size - size of square region over which to calculate the DN values in the 
        center of the array. Typical values of 50-200.  Defaults to using the full frame.
        
    Outputs:
        
        Prints a report of the ratios of the expected number of DNs to the measured
        number of DN and reports the scaling factor required so that the two agree.
    '''
    
    #Because no input is required, check that one was provided.
    if (data==None) & (files==None):
        print('Please provide an input')
        return
    
    #Create RGB arrays    
    r_img,g_img,b_img = create_pixel_maps('BGGR')  
    
    #Setup a boolean array of the region of interest    
    if size=='full':
        central = np.ones((1200,1648))
    else:
        central = np.zeros((1200,1648))
        central[600-size:600+size,824-size:824+size] = 1
    
    #Find the corresponding colored pixel in the provided region of interest    
    r_ind = np.where((r_img==1)&(central==1))
    g_ind = np.where((g_img==1)&(central==1))
    b_ind = np.where((b_img==1)&(central==1))
        
    #If providing three files run a check on the files and load the data
    frames = []
    if files!=None:
        if len(files)!=3:
            print('Please provide 1 bias and 2 flux frames')
        if not os.path.isfile(files[0]):
            print('File 1 does not exist')
        if not os.path.isfile(files[1]):
            print('File 2 does not exist')        
        if not os.path.isfile(files[2]):
            print('File 3 does not exist')
        else:
            for f in files:frames.append(np.asarray(Image.open(f)))
            
            #Subtract the bias from the two exposure frames    
            exp1 = frames[1] - frames[0]
            exp2 = frames[2] - frames[0]
            
####################################################################################################
    #Update to be smart about finding the bias and flux frames
    
    #If providing the raw data       
    else:
        bias_ind = np.where((data['autoexposure']=='0') & (data['exposure']==0))[0][0] #Find bias ind
        flux_inds = np.where((data['autoexposure']=='0') & (data['exposure']>0))[0] #Find flux inds
        
        #To be safe - sort the flux_inds so that the shortest exposure is first
        flux_inds = flux_inds[data['exposure'][flux_inds].argsort()]
        
        #Subtract the bias from the two exposure frames
        exp1 = data['image'][flux_inds[0]] - data['image'][bias_ind]
        exp2 = data['image'][flux_inds[1]] - data['image'][bias_ind]
##################################################################################################### 
    
   
    #Determine the average values in the requested pixels
    red_avgs = np.array([np.average(exp1[r_ind[0],r_ind[1]]),np.average(exp2[r_ind[0],r_ind[1]])])
    green_avgs = np.array([np.average(exp1[g_ind[0],g_ind[1]]),np.average(exp2[g_ind[0],g_ind[1]])])
    blue_avgs = np.array([np.average(exp1[b_ind[0],b_ind[1]]),np.average(exp2[b_ind[0],b_ind[1]])])
    
    #Determine the ratios to expected values
    #The values below are hard coded. Older values commented        
    red_ratios = np.array([290,960])/red_avgs #[310,590]
    green_ratios = np.array([210,700])/green_avgs #[230,430]
    blue_ratios = np.array([110,360])/blue_avgs #[140,240]
    
    #Now print to screen the expected values and the derived scaling values
    print('Red Pixels: 290/%i = %0.1f   960/%i = %0.1f'%(red_avgs[0],red_ratios[0],red_avgs[1],red_ratios[1]))
    print('Green Pixels: 210/%i = %0.1f   700/%i = %0.1f'%(green_avgs[0],green_ratios[0],green_avgs[1],green_ratios[1]))
    print('Blue Pixels: 110/%i = %0.1f   360/%i = %0.1f'%(blue_avgs[0],blue_ratios[0],blue_avgs[1],blue_ratios[1]))
    print('Average Ratio: %0.2f'%(np.average((red_ratios,green_ratios,blue_ratios))))
    print('Acceptable Range: 0.8 - 1.4')             
            
def calculateRN(data=None,files=None):
    '''
    Function to calculate the read noise by looking at the standard deviation of
    the difference of two bias frames.  Zero second exposure time frames are
    required.  Ideally, zero flux frames are also provided.
    
    If data is provided, the script will looking through increasing flux levels
    to find to zero second bias frames to use for the calculation. If None are
    found an error message is printed to screen.
    
    Inputs:
        
        data - data parser produce of the desired frames.  The standard data
        for the photon transfer should work well.
        
        files - if desired, two *full path* file names may also be provided.  These
        should be zero second, (ideally) no flux exposures.
        
    Outputs:
        
        RN - calculated read noise from the standard deviation of the difference
        of the two provided frames.
    '''
    #Make sure input was provided
    if (data==None) & (files==None):
        print('Please provide an input')
        return
    
    #If providing two files, check the files exists and load
    if files!=None:
        if len(files)!=2:
            print('Please provide two files')
        if not os.path.isfile(files[0]):
            print('File 1 does not exist')
        if not os.path.isfile(files[1]):
            print('File 2 does not exist')
        else:
            #Take the difference of the two files, ignoring the side columns
            f1 = np.asarray(Image.open(files[0]))
            f2 = np.asarray(Image.open(files[1]))
            RN = np.std(f1[:,24:-24]-f2[:,24:-24])/np.sqrt(2)  
            return RN          
    
    #If providing the raw data
    else:    
        try:
            #Find "identical" files based off flux and zero integration time
            #Increasing values of flux are used, to attempt to make it as small as possible
            unique_fluxes =  sorted(np.unique(data['flux']))
            for flux in unique_fluxes:
                ind = np.where((data['flux']==flux) & (data['exposure']==0))[0]
                if len(ind)>=2:
                    #Take the difference of the two files, ignoring the side columns
                    f1 = np.asarray(Image.open(data['fname'][ind[0]]))
                    f2 = np.asarray(Image.open(data['fname'][ind[1]]))
                    RN = np.std(f1[:,24:-24]-f2[:,24:-24])/np.sqrt(2)
                    break
            return RN
        except:
            print('There is difficulty finding two identical files')
            print('Please try providing two unique filenames for more robust results')
            

def calculateGain(data,linearity_cut=None,size=50):
    '''
    Script to calculate the gain of the camera from the provided data product.
    This script finds the signal and variance for all possible integration times
    and flux levels.  The primary test prefix for this data is 412TAMB.
    
    10 frames are acquired at each flux level and integration time.  This is to 
    allow for temporal averaging to determine noise, rather than spatial.  However,
    the EQM data demonstrated unrealistically stable temporal variations, and so
    the variance is calculated as the spatial standard deviation of a  difference
    frame between two identical images - in a way very similar to the read noise.
    
    Noise analysis is possible by using differences between all combination of
    frames to generate "temporal" averages.  Average bias frames are generated.
    
    Inputs:
        
        data - data parser product.  Data for the photon transfer is collected
        under prefix 412TAMB.  Provide part numbers accordingly.  Image data
        must be loaded.
          
        linearity_cut - signal DN value up to which to fit the signal vs 
        variance curve.  EQM/FM data suggest a good value of ~1200 DN in 11 bit.
          
        size - size of square region over which to calculate the DN values in the 
        center of the array. Defaults to 50.  Unlike other functions, we do not
        allow the full array to be specified.  This is for speed, cleanliness of
        code, and because the photon transfer never filled the full array
        
    Outputs:
        
        result - dictionary containing the result of the analysis including, the
        slope (gain) and slope error, offset (RN**2) and offset error, and signal 
        and variance values (split by color and combined)
    '''
    
    #Empty lists to hold data
    rsignal,rvariance = [],[]
    gsignal,gvariance = [],[]
    bsignal,bvariance = [],[]

    #Create color pixel maps
    r_img,g_img,b_img = create_pixel_maps('BGGR')    
    
    #Setup a boolean array, selecting region of provided size
    if size=='full':
        central = np.ones((1200,1648))
    else:
        central = np.zeros((1200,1648))
        central[600-size:600+size,824-size:824+size] = 1
    
    #Find the specific indices of each color in the region of interest    
    r_ind = np.where((r_img==1)&(central==1))
    g_ind = np.where((g_img==1)&(central==1))
    b_ind = np.where((b_img==1)&(central==1))
    
    #Determine the unique fluxes in the dataset, we'll loop over these
    uniq_fluxes = np.unique(data['flux'])
    
    #We'll first loop through different fluxes (i.e. different part numbers)
    for flux in uniq_fluxes:

        #Find bias frames for this flux level
        bias_ind = np.where((data['flux']==flux)&(data['exposure']==0))[0]
        #If no bias frames are found, skip
        if len(bias_ind)==0:
            continue
        bias = np.average(data['image'][bias_ind],axis=0) #Average bias frames
        
        #Find non-zero exposure frames
        all_ind = np.where((data['flux']==flux)&(data['exposure']>0))[0]
        #Now determine the exposure time for this flux level
        unique_exps = np.unique(data['exposure'][all_ind])
        
        #Loop over exposure times and find frames
        for exp in unique_exps:
            
            #Find frames of the given exposure time
            gain_ind = np.where((data['flux']==flux)&(data['exposure']==exp))[0]
            #If two frames are not found, then the difference cannot be determined
            if len(gain_ind)<2:
                continue
                
            #We'll calculate the standard deviation and average diff frame from 
            #all the possible combination of frames.  We'll account for any 
            #source drift by scaling the average of the second image to the first
            temp_diffs = []
            combos = list(combinations(range(len(gain_ind)),2))
            for combo in combos:
                data1 = data['image'][gain_ind[combo[0]]]-bias
                data2 = data['image'][gain_ind[combo[1]]]-bias
                temp_diffs.append((data1-data2*np.average(data1)/np.average(data2)))         
            
            avg = np.average(data['image'][gain_ind],axis=0)
            var = np.average(np.asarray(temp_diffs)**2/2,axis=0)
            
            #Calculate the per color averages for the signal and variance
            rsignal.append(np.average(avg[r_ind[0],r_ind[1]]))
            rvariance.append(np.average(var[r_ind[0],r_ind[1]]))
            gsignal.append(np.average(avg[g_ind[0],g_ind[1]]))
            gvariance.append(np.average(var[g_ind[0],g_ind[1]]))
            bsignal.append(np.average(avg[b_ind[0],b_ind[1]]))
            bvariance.append(np.average(var[b_ind[0],b_ind[1]]))
                
    #Stitch the color data together - as the gain is independent of color
    #we fit the complete dataset    
    signal = np.concatenate([rsignal,gsignal,bsignal])
    variance = np.concatenate([rvariance,gvariance,bvariance])

    #Perform an ordinary least squares regression on the data
    gain,gain_err,bias,bias_err = linear_ols_fit(signal,variance,linearity_cut,True)
    
    #Save and return the results
    result = {}
    result['m'] = gain
    result['m_err'] = gain_err
    result['b'] = bias
    result['b_err'] = bias_err
    result['signal'] = {}
    result['signal']['combined'] = signal
    result['signal']['red'] = np.asarray(rsignal)
    result['signal']['green'] = np.asarray(gsignal)
    result['signal']['blue'] = np.asarray(bsignal)
    result['variance'] = {}
    result['variance']['combined'] = variance
    result['variance']['red'] = np.asarray(rvariance)
    result['variance']['green'] = np.asarray(gvariance)
    result['variance']['blue'] = np.asarray(bvariance)

    return result
    
def showSignalVariance(result,RN,RN_err,title = 'Photon Transfer Curve',fname=None):
    '''
    Function to display the result of the gain analysis.  Full well is determined
    as the zero slope of a 5th order polynomial fit to the signal/variance data.  
    
    Inputs:
        
        result - the signal variance result dictionary from calculateGain
        
        RN - the read noise value from calculateRN
        
    Outputs:
        
        Displays a plot of the photon transfer data, colored by filter, and 
        plotting the best fit to the data as well as the value of the determined
        full well.  Associated errors are also reported.
    '''
    
    #First we find the full well.  We approximate it by finding the 
    #zero slope in a 5th order polynomial fit to the data
    signal = result['signal']['combined']
    variance = result['variance']['combined']
    p = np.polyfit(signal,variance,5)
    x = np.linspace(np.min(signal),np.max(signal),1000)
    y = np.polyval(p,x)
    FW = x[np.abs(np.gradient(y)).argmin()]
    
    #Setup the figure
    from matplotlib import pyplot as plt
    plt.figure(figsize=(19,9))
    
    #Plot the data
    plt.plot(result['signal']['red'],result['variance']['red'],'r.',markersize=12)
    plt.plot(result['signal']['green'],result['variance']['green'],'g.',markersize=12)
    plt.plot(result['signal']['blue'],result['variance']['blue'],'b.',markersize=12)
    
    #Format the figure
    plt.tick_params(labelsize=18)
    plt.xlabel('Signal [DN]',fontsize=24)
    plt.ylabel('Variance [DN$^{2}$]',fontsize=24)
    
    #Plot the best fit line to the data as well as the best fit polynomial
    plt.plot(x,x*result['m']+result['b'],'k-')
    plt.plot(x,y,'k--')
    plt.plot(FW,np.polyval(p,FW),'k.',markersize=18) #Place point at full well
    
    #Diplay text of derived parameters and their associated error
    plt.text(100,80,'  Gain: %0.1f$\pm$%0.2f [e$^{-}$/DN]\n'%((1/result['m']),(1/result['m']**2*result['m_err']))+
                    '  Read Noise: %0.1f$\pm$%0.2f [e$^{-}$]\n'%(RN*1/result['m'],RN_err*1/result['m'])+
                    '  Full Well: %0.1f'%((FW*1/result['m']))
                    ,fontsize=18)
    plt.title(title,fontsize=32)
    
    #Scale the y axis of the plot based off the variance
    max_variance = np.max([result['variance']['red'],
                            result['variance']['green'],result['variance']['blue']])    
    plt.ylim(0,1.1*max_variance)
    plt.xlim(50,2300)
    
    if fname is not None:
        plt.savefig(fname,bbox_inches='tight')
        plt.show()
    else:
        plt.show()
    
def calculateLinearity(data,linearity_cut=1500,size=50,flux=None):
    '''
    Simple function to plot a linear fit to the signal vs time data of the multiple
    exposure of the given flux level.  N.B. Data is not bias subtracted here,
    therefore the bias is the offset.
    
    Inputs:
        
        data - data parser product.  Data for the photon transfer is collected
        under prefix 412TAMB.  Provide part numbers accordingly.  Image data
        must be loaded.
        
        linearity_cut - signal DN value up to which to fit the signal vs 
        time curve.  EQM/FM data suggest a good value of ~1200 DN in 11 bit.
          
        size - size of square region over which to calculate the DN values in the 
        center of the array. Defaults to 50.
        
        flux - the specific flux level to use to draw the time data from.  If none
        provided, then the middle flux level in the data is used be default
          
    '''
    
    #If no specific flux is provided, use the middle value
    if flux==None:
        uniq_fluxes = np.unique(data['flux'])
        uniq_fluxes = np.delete(uniq_fluxes,np.where(np.isnan(uniq_fluxes)))
        flux = uniq_fluxes[int(len(uniq_fluxes)/2)]
    
    #List to store the data
    red_signal,red_error = [],[]
    green_signal,green_error = [],[]
    blue_signal,blue_error = [],[]
    
    #Find the indices that match the flux level and associated exposure times
    lin_ind = np.where((data['flux']==flux))[0]
    unique_exps = np.unique(data['exposure'][lin_ind])
        
    #Create color pixel maps
    r_img,g_img,b_img = create_pixel_maps('BGGR')      

    #Setup a boolean array, selecting region of provided size
    if size=='full':
        central = np.ones((1200,1648))
    else:
        central = np.zeros((1200,1648))
        central[600-size:600+size,824-size:824+size] = 1
    
    #Find the specific indices of each color in the region of interest    
    r_ind = np.where((r_img==1)&(central==1))
    g_ind = np.where((g_img==1)&(central==1))
    b_ind = np.where((b_img==1)&(central==1))
    
    #Loop through exposure times, find and average the data from multiple 
    #frames and save the values.  A spatial average and standard deviation 
    #are used for the values and their associated errors.
    for exp in unique_exps:
        
        #Find the indices of this exposure time
        ind = np.where((data['flux']==flux)&(data['exposure']==exp))[0]
        temp_data = np.average(data['image'][ind],axis=0)
        
        #For each color, average the data and calculate error (std)
        red_signal.append(np.average(temp_data[r_ind[0],r_ind[1]])) 
        red_error.append(np.std(temp_data[r_ind[0],r_ind[1]]))
        green_signal.append(np.average(temp_data[g_ind[0],g_ind[1]]))
        green_error.append(np.std(temp_data[g_ind[0],g_ind[1]]))
        blue_signal.append(np.average(temp_data[b_ind[0],b_ind[1]]))
        blue_error.append(np.std(temp_data[b_ind[0],b_ind[1]]))
        
    #Convert to arrays
    red_signal = np.asarray(red_signal)
    red_error = np.asarray(red_error)
    green_signal = np.asarray(green_signal)
    green_error = np.asarray(green_error)
    blue_signal = np.asarray(blue_signal)
    blue_error = np.asarray(blue_error)
 
    
    #Run the linear weighted least squares fitting routine on the data
    red_m,red_m_err,red_b,red_b_err = linear_wls_fit(unique_exps,red_signal,red_error,linearity_cut)
    green_m,green_m_err,green_b,green_b_err = linear_wls_fit(unique_exps,green_signal,green_error,linearity_cut)
    blue_m,blue_m_err,blue_b,blue_b_err = linear_wls_fit(unique_exps,blue_signal,blue_error,linearity_cut)
    
    #Save and return the results
    #Slopes are in values of DN/ms and offset is the bias
    result = {}
    result['red'] = {}
    result['red']['m'] = red_m
    result['red']['m_err'] = red_m_err
    result['red']['b'] = red_b
    result['red']['b_err'] = red_b_err
    result['red']['signal'] = red_signal
    result['red']['error'] = red_error
    result['green'] = {}
    result['green']['m'] = green_m
    result['green']['m_err'] = green_m_err
    result['green']['b'] = green_b
    result['green']['b_err'] = green_b_err
    result['green']['signal'] = green_signal
    result['green']['error'] = green_error
    result['blue'] = {}
    result['blue']['m'] = blue_m
    result['blue']['m_err'] = blue_m_err
    result['blue']['b'] = blue_b
    result['blue']['b_err'] = blue_b_err
    result['blue']['signal'] = blue_signal
    result['blue']['error'] = blue_error
    result['time'] = unique_exps
    
    return result
    
def showLinearity(result,fname=None):
    '''
    Function to display the three linear fits (one for each color) from the 
    calculateLinearity function.
    
    Inputs:
        
        result - output dictionary from the calculateLinearity function
        
    Outputs:
        
        Displays a figure of the three different linear trends for the RGB channels
        of the array as well as printing the derived parameters for the slope (DN/ms)
        and offset (bias) for each of the channels
    '''
    
    from matplotlib import pyplot as plt
    #Setup the figure
    fig,ax = plt.subplots(figsize=(12,8))
    
    #Plot the data
    ax.plot(result['time'],result['red']['signal'],'^',markersize=20,markerfacecolor='none',markeredgecolor='r')
    ax.plot(result['time'],result['green']['signal'],'^',markersize=20,markerfacecolor='none',markeredgecolor='g')
    ax.plot(result['time'],result['blue']['signal'],'^',markersize=20,markerfacecolor='none',markeredgecolor='b')
    
    #Create labels and plot each linear fit
    red_label = 'DN = %.1fx + %.1f'%(result['red']['m'],result['red']['b'])
    ax.plot(result['time'],result['time']*result['red']['m']+result['red']['b'],'r',linewidth=3,label=red_label)
    green_label = 'DN = %.1fx + %.1f'%(result['green']['m'],result['green']['b'])
    ax.plot(result['time'],result['time']*result['green']['m']+result['green']['b'],'g',linewidth=3,label=green_label)
    blue_label = 'DN = %.1fx + %.1f'%(result['blue']['m'],result['blue']['b'])
    ax.plot(result['time'],result['time']*result['blue']['m']+result['blue']['b'],'b',linewidth=3,label=blue_label)
    
    #Format the figure
    ax.set_xlabel('Time [ms]',fontsize=28)
    ax.set_ylabel('Signal [DN]',fontsize=28)
    ax.set_ylim(0,1.1*np.max([np.max(result['red']['signal']),np.max(result['green']['signal']),np.max(result['blue']['signal'])]))
    ax.tick_params(labelsize=22)
    plt.legend(loc=2,prop={'size':'18'},frameon=False)

    if fname is not None:
        plt.savefig(fname,bbox_inches='tight')
        plt.show()
    else:
        plt.show()